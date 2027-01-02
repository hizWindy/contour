/**
 * PLAN-V31 T4-1's browser check: each report fits a laptop's screen (choice 28).
 *
 *   node scripts/one-screen.js                 # from engine/frontend
 *   SHOTS=/some/folder node scripts/one-screen.js   # and a screenshot of each screen there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' made-up reports, with long names and 8 rows in Do next), opens the BD and Sales
 * pipelines and the Strategy meeting report (PLAN-V38 T7-1, with 12 dates slipped) in Chromium,
 * with all 7 reports a Platform admin has in every check, and checks:
 *
 * 1. no vertical scroll at 1280 by 800 and at 1440 by 900, and says which card, if any, scrolls
 *    inside instead; the title row is one line, with every report's tab, the open one in view,
 *    nothing scrolling the page sideways, and the last tab reached by Tab;
 * 2. "See all 8" opens the side panel with all 8 rows, and the side chart opens on a click, with
 *    the page still not scrolling;
 * 3. the BD pipeline's past weekly reports (PLAN-V35 T5-2) open as a tab and scroll inside the
 *    card, and one that isn't sent says "Not sent";
 * 4. a phone (390 by 844) scrolls, with the weekly reports as a card that fits its width;
 * 5. with a "What changed" note under the answer (PLAN-V35 T5-4 and T5-7), each report still fits:
 *    on a short screen (under 860 pixels high) the note is one row and the chart card loses no
 *    more than that row; from 800 pixels high the top 3 rows of Do next show whole and the chart
 *    doesn't scroll inside its card, or by that row at most where it filled the card to the pixel
 *    with no note (BD's funnel at 1280 by 800); and a note that is cut opens whole from the
 *    keyboard ("Read all") and closes again. This runs at 1280 by 720 too, close to the smallest
 *    one screen, where the chart and the list already scroll inside their cards with no note;
 * 6. the team's summary (PLAN-V41 T3-7), on a Tuesday, in light and dark, also at 1920 by 1080,
 *    768 by 1024 and 360 by 780: it is over the weeks, says "From 7 of 9 reports.", and names
 *    whose report each line comes from; on one screen the names of its three parts are in view at
 *    once; an older week's opens from the keyboard; this week's reports say "Not due yet"; that
 *    page still doesn't scroll, and nothing is wider than its card.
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
/** With a note, a short laptop too: one screen starts at 1280 by 700. */
const NOTED_LAPTOPS = [{ width: 1280, height: 720 }, ...LAPTOPS]
const PHONE = { width: 390, height: 844 }
/** The team's summary is looked at in these, each in light and dark, with its parts' columns. */
const SUMMED_SIZES = [
  { width: 1920, height: 1080, touch: false, columns: 3 },
  { width: 1440, height: 900, touch: false, columns: 2 },
  { width: 1280, height: 800, touch: false, columns: 2 },
  { width: 768, height: 1024, touch: true, columns: 2 },
  { width: 390, height: 844, touch: true, columns: 1 },
  { width: 360, height: 780, touch: true, columns: 1 },
]
/** The Tuesday after the tests' week, 10:00 am in Melbourne: AI wrote the summary on the Monday. */
const TUESDAY = new Date('2026-12-15T10:00:00+11:00')
/** Under this height the note is one row (`SHORT_SCREEN` in `one-screen.ts`). */
const SHORT = 860
/** The most a note may take from the chart card and Do next, in pixels: one row on a short screen. */
const NOTE_ROW = 28
/** And on a taller screen: its head and two lines. */
const NOTE_LINES = 84
/** The top rows of Do next a report shows (`GLANCE_ROWS`). */
const ROWS = 3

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
const sx = await server.ssrLoadModule('/src/apps/dashboards/strategy-fixtures.ts')
const claims = await server.ssrLoadModule('/src/apps/dashboards/claims-fixtures.ts')
const cards = await server.ssrLoadModule('/src/apps/dashboards/card-coding-fixtures.ts')
const ops = await server.ssrLoadModule('/src/apps/dashboards/ops-fixtures.ts')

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

/** A key project with a long name: the name opens the tab, so it keeps its address. */
function longProject(index) {
  return `${LONG[index % LONG.length]} - Level 12 fitout and relocation`
}

/** The Strategy meeting report: 8 rows and 12 dates slipped, each with a long name. */
const [SECTIONS, SLIPPED] = sx.STRATEGY.charts
const STRATEGY = {
  ...sx.STRATEGY,
  charts: [
    SECTIONS,
    {
      ...SLIPPED,
      bars: Array.from({ length: 12 }, (_, index) => ({
        ...SLIPPED.bars[index % SLIPPED.bars.length],
        key: `p9${index.toString()}`,
        label: longProject(index),
      })),
    },
  ],
  do_next: Array.from({ length: 8 }, (_, index) => {
    const row = sx.STRATEGY.do_next[index % sx.STRATEGY.do_next.length]
    return {
      ...row,
      key: `${row.kind}:9${index.toString()}`,
      company: { ...row.company, name: longProject(index) },
    }
  }),
}
const REPORTS = { bd: BD, sales: SALES, overview: fx.OVERVIEW, strategy: STRATEGY }

/** A long note, as AI writes one: three full lines, and one thing to do from Do next. */
function noteFor(report) {
  const row = report.do_next[0]
  return {
    kind: 'what_changed',
    title: 'What changed',
    week_start: '2026-12-07',
    lines: [
      {
        text: 'First meetings booked: 3 this week, up 1 on a week ago, and 8 leads were called for the first time.',
        module: null,
      },
      {
        text: 'Most leads still stop after the first call: 5 of the 8 called have no meeting booked since.',
        module: null,
      },
      {
        text: `Start with ${row.company.name}, called 9 days ago with no meeting since.`,
        module: null,
      },
    ],
    ai_written: true,
    reason: null,
    action: {
      action: row.actions[0].action,
      label: row.actions[0].label,
      row_key: row.key,
      module: null,
    },
    made_at: '2026-12-07T07:00:00+11:00',
  }
}
/** Whether the reports come with a note now (check 5). */
let noted = false
/** Every report, in the server's order (`modules.py`): a Platform admin sees all 7. */
const LIST = fx.listOf([
  fx.OVERVIEW_MODULE,
  fx.BD_MODULE,
  fx.SALES_MODULE,
  claims.CLAIMS_MODULE,
  cards.CARD_CODING_MODULE,
  ops.OPS_MODULE,
  sx.STRATEGY_MODULE,
])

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

/**
 * The same with the team's summary (PLAN-V41 T3-7), as full as AI may write one: five lines a part,
 * some from many people. This week's reports are filled in already, and not due yet.
 */
function linesOf(texts) {
  return texts.map((text, index) => {
    const people = PEOPLE.slice(index % PEOPLE.length, (index % PEOPLE.length) + 1 + (index % 3))
    return { text, reports: people.map((_, one) => `r${one.toString()}`), people }
  })
}
const SUMMARY = weekly.teamSummary({
  wins: linesOf([
    `${LONG[0]} agreed to a first meeting on Thursday.`,
    'The test fit for Sample Labs is agreed, and the price goes out this week.',
    'Three old leads rang back after the floor plan email.',
    'Sample Health moved to the proposal stage.',
    'A second site visit is booked with Sample Logistics.',
  ]),
  help: linesOf([
    'A price guide for floors under 500 square metres is missing.',
    'Somebody senior is needed on the Northwind call.',
  ]),
  focus: linesOf([
    'Send Sample Labs its price.',
    'Book the site visit with Northwind before the year ends.',
    'Ring the five leads that asked for a call back.',
  ]),
})
/** The Monday after a week, when its summary is written. */
function writtenAt(week) {
  return new Date(Date.parse(`${week.week_end}T23:56:00Z`)).toISOString()
}
const SUMMED_WEEKS = weekly.teamWeeks({
  weeks: [
    weekly.teamWeek({
      week_start: '2026-12-14',
      reports: PEOPLE.map((person, index) =>
        weekly.teamReport({ id: `now-${index.toString()}`, person, sent: false }),
      ),
    }),
    ...TEAM_WEEKS.weeks.map((week, index) => ({
      ...week,
      summary:
        index === 0
          ? SUMMARY
          : weekly.teamSummary({ from_reports: 4, of_reports: 5, written_at: writtenAt(week) }),
    })),
  ],
  total: 9,
})
/** Whether the weeks come with their summaries now (check 6). */
let summed = false

/** Answers the website's API calls from the samples above. */
async function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
  if (path === '/dashboards') return json(LIST)
  if (path === '/dashboards/bd/weekly-reports') return json(summed ? SUMMED_WEEKS : TEAM_WEEKS)
  const report = /^\/dashboards\/([a-z_]+)$/.exec(path)?.[1]
  if (report && report in REPORTS) {
    const body = REPORTS[report]
    return json(noted && report !== 'overview' ? { ...body, note: noteFor(body) } : body)
  }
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

/** The chart card and Do next, as the eye sees them: heights, and what is cut or scrolls. */
function glance(page) {
  return page.evaluate((rows) => {
    const chart = document.querySelector('[data-slot=chart-tabs]')
    const tab = chart?.querySelector('[data-slot=tabs-content][data-state=active]')
    const list = document.querySelector('[data-slot=do-next][data-glance] ul')
    const items = list ? [...list.children].slice(0, rows) : []
    const box = list?.getBoundingClientRect()
    const whole = items.filter((item) => {
      const at = item.getBoundingClientRect()
      return box && at.top >= box.top - 1 && at.bottom <= box.bottom + 1
    })
    const lines = document.querySelector('[data-slot=report-note] [data-slot=note-lines]')
    const style = lines ? getComputedStyle(lines) : null
    return {
      chart: Math.round(chart?.getBoundingClientRect().height ?? 0),
      // How far the chart scrolls inside its card: 0 or less when it doesn't.
      over: tab ? tab.scrollHeight - tab.clientHeight : 0,
      noteCut: lines
        ? lines.scrollWidth > lines.clientWidth + 1 || lines.scrollHeight > lines.clientHeight + 1
        : false,
      rows: items.length,
      whole: whole.length,
      listBottom: Math.round(box?.bottom ?? 0),
      view: window.innerHeight,
      note: Math.round(
        document.querySelector('[data-slot=report-note]')?.getBoundingClientRect().height ?? 0,
      ),
      noteLines:
        lines && style
          ? Math.round(lines.getBoundingClientRect().height / parseFloat(style.lineHeight))
          : 0,
    }
  }, ROWS)
}

/**
 * The title row on one screen: whether it is one line (the tabs, Whole team or Just me and Ask your
 * numbers each sit beside the title), how many tabs there are and how many show whole, whether the
 * open tab is in view, and whether the page scrolls sideways.
 */
function titleRow(page) {
  return page.evaluate(() => {
    const header = document.querySelector('[data-slot=page-header]')
    const title = header?.firstElementChild?.getBoundingClientRect()
    const row = header?.querySelector('[data-slot=title-row]')
    const nav = row?.querySelector('nav')
    const links = nav ? [...nav.querySelectorAll('[data-module]')] : []
    const open = nav?.querySelector('[aria-current=page]')
    const box = nav?.getBoundingClientRect()
    const inside = (rect) => box && rect.left >= box.left - 1 && rect.right <= box.right + 1
    const middles = row
      ? [...row.children].map((child) => {
          const rect = child.getBoundingClientRect()
          return rect.top + rect.height / 2
        })
      : []
    const tops = links.map((link) => Math.round(link.getBoundingClientRect().top))
    return {
      found: Boolean(title && row && nav),
      oneLine:
        Boolean(title) &&
        middles.length > 0 &&
        middles.every((middle) => middle >= title.top && middle <= title.bottom) &&
        new Set(tops).size <= 1,
      tabs: links.length,
      whole: links.filter((link) => inside(link.getBoundingClientRect())).length,
      openInView: Boolean(open && inside(open.getBoundingClientRect())),
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** The team's summary as the eye sees it: where it is, its columns, and what is cut or too wide. */
function summaryLook(page) {
  return page.evaluate(() => {
    const box = document.querySelector('[data-slot=team-summary]')
    const week = document.querySelector('[data-slot=team-week]')
    const parts = [...(box?.querySelectorAll('[data-slot=team-summary-part]') ?? [])]
    const edge = box?.getBoundingClientRect()
    const wide = [...(box?.querySelectorAll('*') ?? [])].filter((one) => {
      if (one.closest('.sr-only')) return false
      const rect = one.getBoundingClientRect()
      return rect.width > 0 && edge && (rect.right > edge.right + 1 || rect.left < edge.left - 1)
    })
    return {
      over: Boolean(edge && week && edge.bottom <= week.getBoundingClientRect().top + 1),
      columns: new Set(parts.map((part) => Math.round(part.getBoundingClientRect().left))).size,
      titles: parts.filter((part) => {
        const title = part.querySelector('h5')?.getBoundingClientRect()
        const view = part.closest('[data-slot=tabs-content]')?.getBoundingClientRect()
        return title && view && title.top >= view.top - 1 && title.bottom <= view.bottom + 1
      }).length,
      lines: parts.map((part) => part.querySelectorAll('li').length),
      named: parts.every((part) =>
        [...part.querySelectorAll('li')].every(
          (line) => (line.lastElementChild?.textContent ?? '').replace('From ', '').trim() !== '',
        ),
      ),
      wide: wide.length,
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })
}

/** Opens a report and waits for its answer, and for the bars to have grown. */
async function open(page, key) {
  await page.goto(`${base}reporting/${key}`)
  await page.getByRole('region', { name: REPORTS[key].question }).waitFor({ timeout: 30_000 })
  // The splash plays as the website opens (`src/pwa/splash/`), then lifts away: the shots show
  // the report, not the splash.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 })
  await page.waitForTimeout(700)
}

const browser = await chromium.launch()
try {
  for (const size of LAPTOPS) {
    const page = await browser.newPage({ viewport: size })
    await page.route('**/api/v1/**', answer)
    const at = `${size.width.toString()}x${size.height.toString()}`
    for (const key of ['bd', 'sales', 'strategy']) {
      await open(page, key)
      const fit = await measure(page)
      check(fit.height <= fit.view, `${key} at ${at}: page ${fit.height}px, window ${fit.view}px`)
      if (fit.inside.length > 0) console.log(`      scrolls inside: ${fit.inside.join(', ')}`)
      const line = await titleRow(page)
      check(
        line.found && line.oneLine && !line.sideways,
        `${key} at ${at}: the title row is one line, and nothing scrolls the page sideways`,
      )
      check(
        line.tabs === LIST.modules.length && line.openInView,
        `${key} at ${at}: all ${line.tabs} reports' tabs, ${line.whole} in view, the open one too`,
      )
      await shot(page, `${key}-${at}`)

      // The tabs out of view are a Tab away: the browser brings the focused one into view.
      if (key === 'bd') {
        const tabs = page.locator('[data-slot=title-row] nav [data-module]')
        await tabs.first().focus()
        for (let press = 1; press < LIST.modules.length; press += 1) {
          await page.keyboard.press('Tab')
        }
        const last = await page.evaluate(() => {
          const focused = document.activeElement
          const nav = focused?.closest('nav')?.getBoundingClientRect()
          const rect = focused?.getBoundingClientRect()
          return {
            key: focused?.getAttribute('data-module') ?? null,
            inView: Boolean(
              nav && rect && rect.left >= nav.left - 1 && rect.right <= nav.right + 1,
            ),
          }
        })
        check(
          last.key === 'strategy' && last.inView,
          `bd at ${at}: Tab reaches the last report's tab, and it comes into view (${String(last.key)})`,
        )
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        })
      }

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

  // With a note under the answer, the charts and Do next keep their room.
  for (const size of NOTED_LAPTOPS) {
    const page = await browser.newPage({ viewport: size })
    await page.route('**/api/v1/**', answer)
    const at = `${size.width.toString()}x${size.height.toString()}`
    for (const key of ['bd', 'sales']) {
      noted = false
      await open(page, key)
      const bare = await glance(page)
      noted = true
      await open(page, key)
      const box = page.getByRole('region', { name: 'What changed' })
      await box.waitFor()
      const fit = await measure(page)
      const seen = await glance(page)
      const line = await titleRow(page)
      check(
        line.found && line.oneLine && line.tabs === LIST.modules.length && line.openInView,
        `${key} with a note at ${at}: the title row is one line, with all ${line.tabs} reports' tabs`,
      )
      const short = size.height < SHORT
      const room = short ? NOTE_ROW : NOTE_LINES
      const lost = bare.chart - seen.chart
      check(
        fit.height <= fit.view,
        `${key} with a note at ${at}: page ${fit.height}px, window ${fit.view}px`,
      )
      check(
        seen.noteLines <= (short ? 1 : 2),
        `${key} with a note at ${at}: the note is ${seen.noteLines} line(s)`,
      )
      check(
        lost <= room,
        `${key} with a note at ${at}: the chart card is ${seen.chart}px, ${lost}px less than with no note (${room}px at most)`,
      )
      if (size.height >= 800) {
        // A chart that filled its card to the pixel scrolls inside it by the note's row at most.
        check(
          seen.over <= (short ? NOTE_ROW : 0),
          seen.over > 0
            ? `${key} with a note at ${at}: the chart scrolls ${seen.over}px inside its card (${NOTE_ROW}px at most)`
            : `${key} with a note at ${at}: the chart doesn't scroll inside its card`,
        )
      }
      if (size.height >= 800) {
        check(
          seen.rows === ROWS && seen.whole === ROWS && seen.listBottom <= seen.view,
          `${key} with a note at ${at}: ${seen.whole} of ${seen.rows} Do next rows show whole`,
        )
      } else {
        console.log(
          `      ${key} with a note at ${at}: ${seen.whole} of ${seen.rows} Do next rows show whole (${bare.whole} with no note); the rest scroll inside the card`,
        )
      }
      await shot(page, `${key}-${at}-note`)

      // A note that is cut is one press away, from the keyboard, and closes again.
      const more = box.getByRole('button', { name: 'Read all' })
      if (!seen.noteCut) {
        check(
          (await more.count()) === 0,
          `${key} with a note at ${at}: the note shows whole, so there is no "Read all"`,
        )
        continue
      }
      await more.focus()
      await page.keyboard.press('Enter')
      const whole = page.getByRole('dialog', { name: 'What changed' })
      await whole.waitFor()
      const lines = await whole.getByRole('listitem').count()
      const after = await measure(page)
      check(
        lines === 3 && after.height <= after.view,
        `${key} with a note at ${at}: Enter on "Read all" opens all ${lines} lines, page ${after.height}px`,
      )
      await page.waitForTimeout(250)
      await shot(page, `${key}-${at}-note-open`)
      await page.keyboard.press('Escape')
      await whole.waitFor({ state: 'hidden' })
      const back = await more.evaluate((button) => document.activeElement === button)
      check(back, `${key} with a note at ${at}: Esc closes it and the focus is back on "Read all"`)
    }
    noted = false
    await page.close()
  }

  // The team's summary, over the weeks.
  summed = true
  for (const size of SUMMED_SIZES) {
    for (const look of ['light', 'dark']) {
      const page = await browser.newPage({
        viewport: { width: size.width, height: size.height },
        colorScheme: look,
        isMobile: size.touch,
        hasTouch: size.touch,
      })
      if (look === 'dark') {
        await page.addInitScript(() => {
          window.localStorage.setItem('lead-finder-theme', 'dark')
        })
      }
      await page.route('**/api/v1/**', answer)
      await page.clock.setFixedTime(TUESDAY)
      const at = `${size.width.toString()}x${size.height.toString()}, ${look}`
      const file = `bd-${size.width.toString()}-${look}-summary`
      await open(page, 'bd')
      const tab = page.getByRole('tab', { name: 'Weekly reports' })
      const oneScreen = (await tab.count()) > 0
      if (oneScreen) await tab.click()
      const summary = page.getByRole('region', { name: 'Team summary, 7 Dec to 13 Dec' })
      await summary.waitFor()
      await summary.scrollIntoViewIfNeeded()
      await page.waitForTimeout(400)
      const seen = await summaryLook(page)
      check(seen.over, `team summary at ${at}: it is over the weeks`)
      check(
        JSON.stringify(seen.lines) === '[5,2,3]' && seen.named,
        `team summary at ${at}: every line shows, with whose report it is from (${seen.lines.join(', ')})`,
      )
      check(
        seen.columns === size.columns,
        `team summary at ${at}: its three parts are in ${seen.columns} column(s)`,
      )
      if (oneScreen) {
        check(
          seen.titles === 3,
          `team summary at ${at}: ${seen.titles} of its 3 parts' names are in view at once`,
        )
      }
      check(
        seen.wide === 0 && !seen.sideways,
        `team summary at ${at}: nothing is wider than its card or the page`,
      )
      check(
        await summary.getByText('From 7 of 9 reports.').isVisible(),
        `team summary at ${at}: it says how many reports it is from`,
      )
      const waiting = await page.locator('[data-slot=team-week]').first().innerText()
      check(
        /Not due yet/.test(waiting) && !/Not sent/.test(waiting),
        `team summary at ${at}: this week's reports say "Not due yet"`,
      )
      if (oneScreen) {
        const fit = await measure(page)
        check(
          fit.height <= fit.view,
          `team summary at ${at}: page ${fit.height}px, window ${fit.view}px`,
        )
      }
      await shot(page, file)

      // An older week's own, from the keyboard.
      const older = page.getByRole('button', { name: /^Team summary/ }).first()
      await older.focus()
      await page.keyboard.press('Enter')
      await page.getByText('Focus for the week after').first().waitFor()
      await page.waitForTimeout(300)
      const row = await older.boundingBox()
      check(
        row !== null && row.height >= (size.touch ? 44 : 24),
        `team summary at ${at}: an older week's opens with Enter, its row ${Math.round(row?.height ?? 0)}px high`,
      )
      const after = await summaryLook(page)
      check(!after.sideways, `team summary at ${at}: with it open, nothing scrolls sideways`)
      await shot(page, `${file}-older`)
      await page.close()
    }
  }
  summed = false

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
