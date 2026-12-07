/**
 * PLAN-V35 T4-3 and T4-4's browser check: Ops' Jobs page and Reporting's Ops report, by keyboard
 * and on a phone.
 *
 *   node scripts/ops-jobs.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/ops-jobs.js   # and screenshots there, light and dark
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, as
 * a made-up Admin, with the tests' four made-up jobs), opens the pages in Chromium at 1440 by 900,
 * 1280 by 800 and 390 by 844 (a phone, with a finger), and checks:
 *
 * 1. **Jobs:** the page's title, the "This week" box, the four jobs, a late job and an over-budget
 *    job said in words, and no sideways scroll.
 * 2. **List to job to stage move.** On a laptop with the keyboard alone: J marks a row, Enter
 *    opens its panel (the address gets `?job=`), Tab reaches "Move to ...", Enter moves the stage
 *    with the job's version, the panel and the list show the new stage, a toast offers Undo, and
 *    Escape closes the panel and puts the focus back on the row. On the phone the same with taps,
 *    and the panel's buttons are 44px tall or more.
 * 3. **The Ops report:** the question, four cards ("4 of 6", never "4 of 6 of 6"), the stages in
 *    order, the budget chart, Do next, no sideways scroll, and on the two laptop sizes the whole
 *    report on one screen. A stage's bar, by keyboard, opens the Jobs list with that stage picked.
 *
 * It prints each check, then "All checks passed." and code 0, or the failed checks and code 1.
 * Nothing is sent anywhere: an API call it doesn't know gets a 404 here, and the dev server's own
 * `/api` proxy points at a closed port while it runs. Made-up names only.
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
/** A control's smallest height on touch (DESIGN.md "Touch"). */
const TAP = 44

// Any call that slips past the routes here fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5309, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5309/'
const { ALL_FEATURES } = await server.ssrLoadModule('/src/auth/can.ts')
const jobs = await server.ssrLoadModule('/src/apps/ops/jobs/fixtures.ts')
const reports = await server.ssrLoadModule('/src/apps/dashboards/fixtures.ts')
const opsReport = await server.ssrLoadModule('/src/apps/dashboards/ops-fixtures.ts')

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'al@example.test',
    username: 'al',
    name: 'Al Sample',
    position: null,
    role: 'admin',
    apps: ['lead_finder', 'companies', 'dashboards', 'ops'],
    features: ALL_FEATURES,
    hubspot: 'linked',
  },
  session: null,
  platform_admin_name: 'Al Sample',
}

const STAGE_LABELS = Object.fromEntries(jobs.STAGES.map((stage) => [stage.key, stage.label]))
const STAGE_KEYS = jobs.STAGES.map((stage) => stage.key)

/** The stage after this one, in the order a job goes through them. */
function nextStage(stage) {
  return STAGE_KEYS[STAGE_KEYS.indexOf(stage) + 1] ?? null
}

/** A page's own fake server: its jobs, and what was sent. */
function fakeServer() {
  const state = { jobs: jobs.JOBS.map((job) => structuredClone(job)), sent: [] }
  const live = () => state.jobs.filter((job) => job.deleted_at === null)
  const answer = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(ME)
    if (path === '/ops/stages') return json({ stages: jobs.STAGES })
    if (path === '/ops/managers') return json({ people: jobs.MANAGERS })
    if (path === '/ops/clients') return json({ clients: [] })
    if (path === '/ops/jobs/this-week') {
      const late = live().filter((job) => job.late)
      const row = (job, line) => ({
        id: job.id,
        client_name: job.client_name,
        site_address: job.site_address,
        stage: job.stage,
        stage_label: job.stage_label,
        manager: job.manager,
        handover_day: job.handover_day,
        days_late: job.days_late,
        line,
      })
      const due = live().filter(
        (job) =>
          job.stage !== 'done' &&
          job.handover_day !== null &&
          job.handover_day >= jobs.TODAY &&
          job.handover_day <= '2026-12-13',
      )
      return json({
        from_day: jobs.TODAY,
        to_day: '2026-12-13',
        handovers: due.map((job) => row(job, `Thursday 10 Dec. ${job.stage_label}`)),
        handovers_total: due.length,
        late: late.map((job) => row(job, `${String(job.days_late)} days late`)),
        late_total: late.length,
        variations: [],
        variations_total: 0,
      })
    }
    if (path === '/ops/jobs' && method === 'GET') {
      const stages = url.searchParams.getAll('stage')
      const rows = live().filter((job) => stages.length === 0 || stages.includes(job.stage))
      state.sent.push({ method, path, search: url.search })
      return json({ items: rows.map(jobs.rowOf), total: rows.length, limit: 50, offset: 0 })
    }
    const move = /^\/ops\/jobs\/([^/]+)\/stage$/.exec(path)
    if (move && method === 'POST') {
      const body = request.postDataJSON()
      state.sent.push({ method, path, body })
      const job = state.jobs.find((one) => one.id === move[1])
      if (!job) return json({ title: 'Not found', status: 404, code: 'job_not_found' }, 404)
      if (body.version !== job.version) {
        return json(
          {
            title: 'This job changed while you had it open',
            status: 409,
            detail: 'Someone else saved a change to it.',
            code: 'job_changed',
            request_id: 'O1',
          },
          409,
        )
      }
      job.stage = body.stage
      job.stage_label = STAGE_LABELS[body.stage]
      job.version += 1
      return json(job)
    }
    const one = /^\/ops\/jobs\/([^/]+)$/.exec(path)
    if (one && method === 'GET') {
      const job = state.jobs.find((item) => item.id === one[1])
      return job ? json(job) : json({ title: 'Not found', status: 404, code: 'job_not_found' }, 404)
    }
    if (path === '/dashboards') {
      return json(
        reports.listOf([
          reports.OVERVIEW_MODULE,
          reports.BD_MODULE,
          reports.SALES_MODULE,
          opsReport.OPS_MODULE,
        ]),
      )
    }
    if (path === '/dashboards/ops') return json(opsReport.OPS)
    return json(
      {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: null,
        request_id: 'O0',
      },
      404,
    )
  }
  return { state, answer }
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** True when the whole page scrolls sideways. */
function scrollsSideways(page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
}

/** What the focus is on: its role or tag, and its name. */
function focused(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return { role: 'none', name: '' }
    const label = element.getAttribute('aria-label') ?? element.textContent ?? ''
    return {
      role: element.getAttribute('role') ?? element.tagName.toLowerCase(),
      name: label.trim().replace(/\s+/g, ' '),
    }
  })
}

/** Presses Tab until the focus is on the control named `name` (its start), or gives up. */
async function tabTo(page, role, name, most = 60) {
  const trail = []
  for (let presses = 0; presses <= most; presses += 1) {
    const now = await focused(page)
    if (now.role === role && now.name.startsWith(name)) return true
    trail.push(`${now.role} "${now.name.slice(0, 30)}"`)
    if (presses < most) await page.keyboard.press('Tab')
  }
  console.log(`      Tab went: ${trail.join(' > ')}`)
  return false
}

/** The Jobs list's rows, as the page shows them: each one's id and words. */
function rowsOf(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('ul[aria-label="Jobs"] > li[data-row-id]')].map((row) => ({
      id: row.getAttribute('data-row-id'),
      words: (row.textContent ?? '').replace(/\s+/g, ' '),
      marked: row.getAttribute('data-state') === 'selected',
    })),
  )
}

async function openJobs(page, search = '') {
  await page.goto(`${base}ops/jobs${search}`)
  // By its markup, not its role: with a job open on a phone, the page behind the panel is hidden
  // from a screen reader.
  await page.locator('h1', { hasText: 'Jobs' }).waitFor({ timeout: 30_000 })
  await page.locator('ul[aria-label="Jobs"] > li[data-row-id]').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)
}

async function checkJobs(browser, size, kind, touch) {
  const context = await browser.newContext({ viewport: size, isMobile: touch, hasTouch: touch })
  const page = await context.newPage()
  const { state, answer } = fakeServer()
  await page.route('**/api/v1/**', answer)
  await openJobs(page)

  const rows = await rowsOf(page)
  check(rows.length === 4, `${kind}, Jobs: ${String(rows.length)} jobs listed`)
  check(!(await scrollsSideways(page)), `${kind}, Jobs: the page doesn't scroll sideways`)
  check(
    (await page.getByRole('region', { name: 'This week' }).count()) === 1,
    `${kind}, Jobs: the "This week" box is there`,
  )
  const logistics = rows.find((row) => row.id === jobs.LOGISTICS_ID)
  check(
    Boolean(logistics?.words.includes('Late')) && Boolean(logistics?.words.includes('Over budget')),
    `${kind}, Jobs: a late, over-budget job says "Late" and "Over budget" in words`,
  )
  await shot(page, `ops-jobs-${kind}`)

  // The job to move: the first in the list whose next stage isn't Done (Done asks for a day).
  const order = rows.map((row) => state.jobs.find((job) => job.id === row.id))
  const index = order.findIndex((job) => {
    const next = job ? nextStage(job.stage) : null
    return next !== null && next !== 'done'
  })
  const target = order[index]
  const next = nextStage(target.stage)
  const moveName = `Move to ${STAGE_LABELS[next]}`

  if (touch) {
    await page.locator(`li[data-row-id="${target.id}"] a`).first().tap()
  } else {
    // J marks the next row each time; Enter opens the marked one.
    for (let presses = 0; presses <= index; presses += 1) await page.keyboard.press('j')
    const marked = (await rowsOf(page)).find((row) => row.marked)
    check(marked?.id === target.id, `${kind}, Jobs: J marks ${target.client_name}'s row`)
    await page.keyboard.press('Enter')
  }
  const panel = page.getByRole('dialog', { name: target.client_name })
  await panel.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(500)
  check(
    new URL(page.url()).searchParams.get('job') === target.id,
    `${kind}, Jobs: the open job is in the address (?job=)`,
  )
  check(!(await scrollsSideways(page)), `${kind}, job panel: the page doesn't scroll sideways`)
  const panelSideways = await panel.evaluate((box) => box.scrollWidth > box.clientWidth + 1)
  check(!panelSideways, `${kind}, job panel: the panel doesn't scroll sideways`)
  await shot(page, `ops-job-${kind}`)

  if (touch) {
    const small = await panel.evaluate(
      (box, tap) =>
        [...box.querySelectorAll('button, [role=combobox], a')]
          .filter((control) => control.getBoundingClientRect().height > 0)
          .map((control) => ({
            name: (control.getAttribute('aria-label') ?? control.textContent ?? '').trim(),
            height: control.getBoundingClientRect().height,
          }))
          .filter((control) => control.height < tap - 0.5),
      TAP,
    )
    check(
      small.length === 0,
      `${kind}, job panel: every control is ${String(TAP)}px tall or more ${small
        .map((control) => `${control.name.slice(0, 24)} ${control.height.toFixed(0)}px`)
        .join(', ')}`,
    )
    await panel.getByRole('button', { name: moveName }).tap()
  } else {
    check(await tabTo(page, 'button', moveName), `${kind}, job panel: Tab reaches "${moveName}"`)
    await page.keyboard.press('Enter')
  }
  await page.waitForTimeout(700)
  const sent = state.sent.find((item) => item.method === 'POST')
  check(
    sent?.path === `/ops/jobs/${target.id}/stage` &&
      sent.body.stage === next &&
      sent.body.version === target.version - 1,
    `${kind}, stage move: sent ${JSON.stringify(sent?.body)} (the job's version before the move)`,
  )
  const afterNext = nextStage(next)
  const nowOffers = afterNext && afterNext !== 'done' ? `Move to ${STAGE_LABELS[afterNext]}` : null
  if (nowOffers) {
    check(
      (await panel.getByRole('button', { name: nowOffers }).count()) === 1,
      `${kind}, stage move: the panel now offers "${nowOffers}"`,
    )
  } else {
    check(
      (await panel.getByText(STAGE_LABELS[next]).count()) > 0,
      `${kind}, stage move: the panel shows ${STAGE_LABELS[next]}`,
    )
  }
  const toast = page
    .locator('[data-sonner-toast]')
    .filter({ hasText: `Moved to ${STAGE_LABELS[next]}.` })
  check(
    (await toast.count()) === 1,
    `${kind}, stage move: a toast says "Moved to ${STAGE_LABELS[next]}."`,
  )
  check(
    (await toast.getByRole('button', { name: 'Undo' }).count()) === 1,
    `${kind}, stage move: the toast offers Undo`,
  )
  const moved = (await rowsOf(page)).find((row) => row.id === target.id)
  check(
    Boolean(moved?.words.includes(STAGE_LABELS[next])),
    `${kind}, stage move: the list shows ${STAGE_LABELS[next]} on the row`,
  )
  await shot(page, `ops-job-moved-${kind}`)

  if (!touch) {
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached', timeout: 10_000 })
    check(
      new URL(page.url()).searchParams.get('job') === null,
      `${kind}, Jobs: Escape closes the panel, and the address loses ?job=`,
    )
    // The focus moves a moment after the panel has gone.
    await page.waitForTimeout(300)
    const back = await page.evaluate(() => {
      const element = document.activeElement
      return {
        row: element?.closest('li[data-row-id]')?.getAttribute('data-row-id') ?? null,
        on: `${element?.tagName.toLowerCase() ?? 'nothing'} "${(element?.textContent ?? '').trim().slice(0, 30)}"`,
      }
    })
    check(
      back.row === target.id,
      `${kind}, Jobs: the focus goes back to the job's row (it is on ${back.on})`,
    )
  }
  await context.close()
}

async function openReport(page) {
  await page.goto(`${base}reporting/ops`)
  await page.getByRole('region', { name: opsReport.OPS.question }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(600)
}

async function checkReport(browser, size, kind, touch) {
  const context = await browser.newContext({ viewport: size, isMobile: touch, hasTouch: touch })
  const page = await context.newPage()
  const { state, answer } = fakeServer()
  await page.route('**/api/v1/**', answer)
  await openReport(page)

  const cards = await page.evaluate(() =>
    [...document.querySelectorAll('[data-slot=kpi-card]')].map((card) => ({
      key: card.getAttribute('data-kpi'),
      words: (card.textContent ?? '').replace(/\s+/g, ' '),
      link: card.querySelector('[data-slot=kpi-link]')?.getAttribute('href') ?? null,
    })),
  )
  check(cards.length === 4, `${kind}, Ops report: ${String(cards.length)} cards`)
  const onTime = cards.find((card) => card.key === 'jobs_on_time')
  check(
    Boolean(onTime?.words.includes('4 of 6')) && !onTime?.words.includes('of 6 of 6'),
    `${kind}, Ops report: jobs on time reads "4 of 6", once`,
  )
  check(
    cards.every((card) => card.link?.startsWith('/ops/jobs?')),
    `${kind}, Ops report: each card's name opens the Jobs list with its filter`,
  )
  check(!(await scrollsSideways(page)), `${kind}, Ops report: the page doesn't scroll sideways`)
  const stages = await page.evaluate(() =>
    [...document.querySelectorAll('[data-slot=bar-rows] [data-slot=chart-row-link]')].map((link) =>
      link.getAttribute('href'),
    ),
  )
  check(
    JSON.stringify(stages) ===
      JSON.stringify(opsReport.STAGE_BARS.map((bar) => `/ops/jobs?stage=${bar.key}`)),
    `${kind}, Ops report: the stages are in the order a job goes through them`,
  )
  if (!touch) {
    const fit = await page.evaluate(() => ({
      height: document.documentElement.scrollHeight,
      view: window.innerHeight,
    }))
    check(
      fit.height <= fit.view + 1,
      `${kind}, Ops report: the whole report is on one screen (${String(fit.height)}px of ${String(fit.view)}px)`,
    )
    // The budget chart is the second tab on one screen.
    await page.getByRole('tab', { name: 'Budget used against work done' }).click()
    await page.waitForTimeout(400)
  }
  const progress = await page.evaluate(() => {
    const box = document.querySelector('[data-slot=progress-rows]')
    const rows = [...(box?.querySelectorAll('[data-slot=chart-row-link]') ?? [])]
    return {
      rows: rows.length,
      over: box?.querySelector('[data-mark=over-budget]')?.textContent ?? null,
      cut: rows.filter((row) => row.scrollWidth > row.clientWidth + 1).length,
    }
  })
  check(
    progress.rows === 5,
    `${kind}, Ops report: the budget chart lists ${String(progress.rows)} jobs`,
  )
  check(
    progress.over === 'Over budget',
    `${kind}, Ops report: a job past its budget says "Over budget" in words`,
  )
  check(progress.cut === 0, `${kind}, Ops report: no job's row is cut off sideways`)
  if (touch) await page.locator('[data-slot=progress-rows]').scrollIntoViewIfNeeded()
  await shot(page, `ops-report-budget-${kind}`)
  if (!touch) {
    await page.getByRole('tab', { name: 'Open jobs by stage' }).click()
    await page.waitForTimeout(400)
  }
  await shot(page, `ops-report-${kind}`)

  // A stage's bar opens the Jobs list with that stage picked: by keyboard on a laptop.
  const bar = opsReport.STAGE_BARS[2]
  const link = page.locator(`[data-slot=chart-row-link][href="/ops/jobs?stage=${bar.key}"]`)
  if (touch) {
    await link.scrollIntoViewIfNeeded()
    await link.tap()
  } else {
    await link.focus()
    const ring = await link.evaluate((element) => getComputedStyle(element).outlineStyle !== 'none')
    check(ring, `${kind}, Ops report: a bar shows where the focus is`)
    await page.keyboard.press('Enter')
  }
  await page.getByRole('heading', { level: 1, name: 'Jobs' }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(600)
  check(
    new URL(page.url()).searchParams.get('stage') === bar.key,
    `${kind}, Ops report: the ${bar.label} bar opens Jobs with that stage in the address`,
  )
  const asked = state.sent.filter((item) => item.method === 'GET' && item.path === '/ops/jobs')
  check(
    asked.some((item) => new URLSearchParams(item.search).getAll('stage').includes(bar.key)),
    `${kind}, Ops report: the list asks for ${bar.label}'s jobs only`,
  )
  await context.close()
}

const browser = await chromium.launch()
try {
  for (const [size, kind, touch] of [
    [LAPTOP, '1440x900', false],
    [SMALL_LAPTOP, '1280x800', false],
    [PHONE, 'phone', true],
  ]) {
    await checkJobs(browser, size, kind, touch)
    await checkReport(browser, size, kind, touch)
  }

  // Dark, for the look: the list with a job open, and the report. Saved only.
  if (SHOTS) {
    for (const [size, kind, mobile] of [
      [LAPTOP, '1440x900-dark', false],
      [PHONE, 'phone-dark', true],
    ]) {
      const context = await browser.newContext({
        viewport: size,
        colorScheme: 'dark',
        isMobile: mobile,
        hasTouch: mobile,
      })
      await context.addInitScript(() => {
        window.localStorage.setItem('lead-finder-theme', 'dark')
      })
      const page = await context.newPage()
      await page.route('**/api/v1/**', fakeServer().answer)
      await openJobs(page, `?job=${jobs.NORTHWIND_ID}`)
      await page.getByRole('dialog').waitFor({ timeout: 10_000 })
      await page.waitForTimeout(500)
      await shot(page, `ops-job-${kind}`)
      await openReport(page)
      await shot(page, `ops-report-${kind}`)
      await context.close()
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
