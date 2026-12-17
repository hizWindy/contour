/**
 * The Strategy meeting's design kit in a browser (PLAN-V38 T1-4, choices 29 to 37).
 *
 *   node scripts/strategy-kit.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/strategy-kit.js   # and a screenshot of each view, size and theme
 *
 * It starts the website with Vite on a free port and opens the kit's own page
 * (`src/test/strategy-kit/`, which the build never ships), with made-up projects. There is no
 * backend and nothing asks for one: the dev server's `/api` proxy points at a closed port. At 390,
 * 768, 1280, 1440 and 1920px wide, in light and dark, it checks:
 *
 * 1. nothing scrolls sideways and nothing is cut off, on each view;
 * 2. the tile rows: two across on a phone and a tablet, with the Now tile (and a last tile on its
 *    own) the whole width; on a laptop, every tile in one row (and at 1024 by 768, with the side
 *    menu open, 3 tiles in one row and 4 still two across);
 * 3. the projects: a card on a phone; two lines on a tablet (whose side menu starts shut, as in
 *    the app under 1024px) and at 1024 by 768; from 1280px the seven columns, each fact under its
 *    head and the value right-aligned. On a phone a section's header, with its total, stays under
 *    the top bar while its cards scroll. A folded section opens, by click and by keyboard, and a
 *    click on a row opens that project;
 * 4. the save bar: held under the top bar on a tablet and a laptop; pinned at a phone's bottom,
 *    where the last draft still ends above it; on the bar's glass; and its saved state;
 * 5. the meeting screen: three columns from 1280px (and at 1366 by 768); under 1280px the agenda
 *    and "So far" open from its top bar (from the side, or from the bottom on a phone, and Esc
 *    gives the focus back); on a phone the bar is one line; the bar on the glass; the project's
 *    name at 36px;
 * 6. on a phone, the section headers and the bars' buttons are 44px tall or more;
 * 7. with reduced transparency (Chromium's own emulation), every glass on the kit is solid: the
 *    tiles are the card colour with no edge, and the bars have no blur.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Made-up names
 * only, and nothing is sent anywhere.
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
const PAGE = 'src/test/strategy-kit/index.html'
const SIZES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]
/** The meeting room's other screen, a laptop's (PLAN-V38 "Screen sizes"). */
const SMALL_LAPTOP = { width: 1366, height: 768 }
/** The smallest laptop, or a tablet on its side: the side menu is open from here. */
const SMALLEST_LAPTOP = { width: 1024, height: 768 }

/**
 * The page's box in the stand-in frame, as in the app: the side menu (3.25rem shut from 768px,
 * 16rem open from 1024px), the page's 90rem at most, and its 16px or 24px each side.
 */
function pageBox(width) {
  const menu = width >= 1024 ? 256 : width >= 768 ? 52 : 0
  return Math.min(width - menu, 1440) - (width >= 640 ? 48 : 32)
}

/** A tile row is one row once each tile has room: 3 tiles from 672px, 4 from 768px. */
const oneRow = (box, count) => box >= (count <= 3 ? 672 : 768)

/** A project's shape by its list's box: a card, two lines from 576px, seven columns from 960px. */
const shapeOf = (box) => (box < 576 ? 'card' : box < 960 ? 'lines' : 'table')
const THEMES = ['light', 'dark']
/** What shows once each view has drawn. */
const READY = {
  projects: '[data-slot="project-list"]',
  status: '[data-slot="save-bar"]',
  saved: '[data-slot="save-bar"]',
  meeting: '[data-slot="meeting-frame"]',
}
/** The stand-in top bar's height: the save bar and a phone's section header sit under it. */
const TOP_BAR = 56
const FOCUS = 'Focus follow-up projects'

// Any call that slips out fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const near = (a, b, by = 1.5) => Math.abs(a - b) <= by

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5305, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5305/'

async function open(page, view, theme) {
  await page.goto(`${base}${PAGE}?view=${view}&theme=${theme}`)
  await page.locator(READY[view]).first().waitFor({ timeout: 60_000 })
  await page.evaluate(() => document.fonts.ready)
  // The motion kit's first frames, then nothing moves.
  await page.waitForTimeout(400)
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  // From the top, so the held bars are where they are on arrival.
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(100)
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/**
 * Sideways scroll, and anything past the screen's edge or cut inside its box. What a box of its
 * own clips (a progress bar's fill, slid to the left) counts only as far as that box shows it:
 * whether that box cuts something off is the second test, on the box itself.
 */
function measure(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const clips = (element) => ['hidden', 'clip'].includes(getComputedStyle(element).overflowX)
    const cut = []
    for (const element of document.querySelectorAll('#root *')) {
      // Words only for screen readers (`sr-only`) are 1px on purpose.
      const rect = element.getBoundingClientRect()
      if (rect.width <= 1 || rect.height <= 1) continue
      let { left, right } = rect
      for (let box = element.parentElement; box; box = box.parentElement) {
        if (!clips(box)) continue
        const shown = box.getBoundingClientRect()
        left = Math.max(left, shown.left)
        right = Math.min(right, shown.right)
      }
      const name = `${element.tagName.toLowerCase()} "${(element.textContent ?? '').trim().slice(0, 40)}"`
      if (right > width + 1 || left < -1) cut.push(`${name} runs past the edge`)
      else if (clips(element) && element.scrollWidth > element.clientWidth + 1)
        cut.push(`${name} is cut off`)
    }
    return { sideways: document.documentElement.scrollWidth > window.innerWidth, cut }
  })
}

function fits(fit, at) {
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
}

/** Each tile row: its width and each tile's place. */
function tileRows(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-slot="tile-row"]')].map((row) => ({
      width: row.getBoundingClientRect().width,
      tiles: [...row.children].map((tile) => {
        const rect = tile.getBoundingClientRect()
        return { name: tile.getAttribute('data-tile'), top: rect.top, width: rect.width }
      }),
    })),
  )
}

function checkTiles(rows, at, box) {
  check(rows.length === 2, `${at}: two tile rows show (${String(rows.length)})`)
  for (const row of rows) {
    const [first, ...rest] = row.tiles
    const what = `${at}: the row from ${first?.name ?? 'nothing'}`
    if (!first) continue
    if (oneRow(box, row.tiles.length)) {
      check(
        row.tiles.every((tile) => near(tile.top, first.top)),
        `${what} has all ${String(row.tiles.length)} tiles in one row`,
      )
      check(
        row.tiles.every((tile) => near(tile.width, first.width)),
        `${what} has tiles of one width`,
      )
    } else {
      check(near(first.width, row.width), `${what}: its first tile is the whole width`)
      // The rest two across; a last one on its own the whole width.
      for (let index = 0; index < rest.length; index += 2) {
        const left = rest[index]
        const right = rest[index + 1]
        if (right) {
          check(
            near(left.top, right.top) && near(left.width, right.width),
            `${what}: ${left.name} and ${right.name} are side by side`,
          )
        } else {
          check(
            near(left.width, row.width),
            `${what}: ${left.name}, on its own, is the whole width`,
          )
        }
      }
    }
  }
}

/** The first list's heads and rows, with each part's place. */
function projectShapes(page) {
  return page.evaluate(() => {
    const shown = (element) => element && getComputedStyle(element).display !== 'none'
    const list = document.querySelector('[data-slot="project-list"]')
    const heads = list?.querySelector('[data-slot="project-heads"]')
    const box = (element) => {
      const rect = element.getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
    }
    const rows = [...(list?.querySelectorAll('li') ?? [])].map((row) => {
      const parts = {}
      for (const part of row.querySelectorAll(':scope > [data-part]')) {
        parts[part.getAttribute('data-part')] = { ...box(part), shown: shown(part) }
      }
      const money = row.querySelector('[data-part="value"] .tabular-nums')
      return { parts, money: money ? box(money) : null }
    })
    return {
      headsShown: shown(heads),
      heads: heads ? [...heads.children].map((head) => box(head)) : [],
      rows,
    }
  })
}

const PARTS = ['project', 'value', 'dates', 'rating', 'status', 'rep', 'next']

function checkShapes(shapes, at, shape) {
  const [row] = shapes.rows
  if (!row) {
    check(false, `${at}: the projects show`)
    return
  }
  const { parts } = row
  if (shape === 'card') {
    check(!shapes.headsShown, `${at}: a card has no heads`)
    check(
      ['rating', 'rep', 'next'].every((name) => !parts[name]?.shown),
      `${at}: a card leaves the rating, the rep and the next action to the panel`,
    )
    check(
      near(parts.value.top, parts.dates.top) && parts.value.right <= parts.dates.left,
      `${at}: a card has the value and the contract date side by side`,
    )
    check(parts.status.top >= parts.value.bottom, `${at}: a card has the status under them`)
  } else if (shape === 'lines') {
    check(!shapes.headsShown, `${at}: two lines have no heads`)
    check(
      ['project', 'value', 'dates', 'rating'].every((name) =>
        near(parts[name].top, parts.project.top),
      ),
      `${at}: the first line has the project, the value, the dates and the rating`,
    )
    check(
      ['status', 'rep', 'next'].every(
        (name) => parts[name].shown && parts[name].top >= parts.project.bottom,
      ),
      `${at}: the second line has the status, the rep and the next action`,
    )
  } else {
    check(shapes.headsShown, `${at}: the seven columns have their heads`)
    for (const candidate of shapes.rows) {
      const lined = PARTS.every(
        (name, index) =>
          candidate.parts[name] &&
          near(candidate.parts[name].left, shapes.heads[index]?.left ?? -99),
      )
      check(lined, `${at}: each fact of a row is under its head`)
      if (!lined) break
    }
    const valued = shapes.rows.filter((candidate) => candidate.money)
    check(
      valued.length > 0 &&
        valued.every((candidate) => near(candidate.money.right, candidate.parts.value.right)),
      `${at}: the value is right-aligned`,
    )
  }
}

/** On a phone: a section's header stays under the top bar while its cards scroll. */
async function checkStickyHeader(page, at) {
  await page.evaluate(() => {
    const list = document.querySelector('[data-slot="project-section"] [data-slot="project-list"]')
    if (list) window.scrollTo(0, window.scrollY + list.getBoundingClientRect().top + 200)
  })
  await page.waitForTimeout(100)
  const head = await page.evaluate(
    () =>
      document.querySelector('[data-slot="project-section"] :is(h2, h3)')?.getBoundingClientRect()
        .top ?? null,
  )
  check(
    head !== null && near(head, TOP_BAR),
    `${at}: a section's header, with its total, stays under the top bar (${String(head)}px)`,
  )
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
}

async function checkFold(page, at, keyboard) {
  const header = page.getByRole('button', { name: new RegExp(`^${FOCUS}`) })
  const before = await header.getAttribute('aria-expanded')
  if (keyboard) {
    await header.focus()
    await page.keyboard.press('Enter')
  } else {
    await header.click()
  }
  await page.getByRole('list', { name: FOCUS }).waitFor()
  check(
    before === 'false' && (await header.getAttribute('aria-expanded')) === 'true',
    `${at}: Focus follow-up starts folded, and opens by ${keyboard ? 'keyboard' : 'click'}`,
  )
  await page.waitForTimeout(700)
}

async function checkRowClick(page, at) {
  // Its status words, away from the company's button and the draft's link.
  await page.locator('[data-row-id="deal-2"] [data-part="status"] p').first().click()
  const opened = await page.locator('[data-slot="kit-opened"]').getAttribute('data-opened')
  check(opened === 'deal-2', `${at}: a click on a row opens that project (${String(opened)})`)
}

async function touchSizes(page, at, selector, what) {
  const heights = await page.evaluate(
    (query) =>
      [...document.querySelectorAll(query)]
        .filter((element) => element.getBoundingClientRect().width > 1)
        .map((element) => Math.round(element.getBoundingClientRect().height)),
    selector,
  )
  check(
    heights.length > 0 && heights.every((height) => height >= 44),
    `${at}: ${what} are 44px or more (${heights.join(', ')})`,
  )
}

async function checkProjects(browser, size, theme) {
  const at = `projects ${String(size.width)} ${theme}`
  const page = await browser.newPage({ viewport: size, colorScheme: theme })
  await open(page, 'projects', theme)
  const phone = size.width < 640
  const box = pageBox(size.width)
  checkTiles(await tileRows(page), at, box)
  await checkFold(page, at, theme === 'dark')
  checkShapes(await projectShapes(page), at, shapeOf(box))
  fits(await measure(page), at)
  if (phone) {
    await touchSizes(
      page,
      at,
      '[data-slot="project-section"] :is(h2, h3) button',
      "the sections' headers",
    )
    await checkStickyHeader(page, at)
  }
  if (theme === 'light') await checkRowClick(page, at)
  await shot(page, `kit-projects-${String(size.width)}-${theme}`)
  await page.close()
}

async function checkStatus(browser, size, theme, saved) {
  const view = saved ? 'saved' : 'status'
  const at = `${view} ${String(size.width)} ${theme}`
  const page = await browser.newPage({ viewport: size, colorScheme: theme })
  await open(page, view, theme)
  const phone = size.width < 640
  const bar = page.locator('[data-slot="save-bar"]')
  const glass = await bar.evaluate((element) => getComputedStyle(element).backdropFilter)
  check(glass.includes('blur'), `${at}: the save bar is on the bar's glass (${glass})`)
  if (saved) {
    check(
      (await page.getByRole('status').textContent())?.includes('Saved to HubSpot at 4:12 pm') ===
        true,
      `${at}: the bar says what was saved`,
    )
    check(
      (await page.locator('[data-slot="save-bar-ready"]').count()) === 0,
      `${at}: the count and the button give way to what was saved`,
    )
  }
  fits(await measure(page), at)
  if (phone) {
    const place = await page.evaluate(() => {
      const element = document.querySelector('[data-slot="save-bar"]')
      const drafts = document.querySelectorAll('[data-slot="kit-drafts"] article')
      window.scrollTo(0, document.documentElement.scrollHeight)
      const rect = element.getBoundingClientRect()
      const last = drafts[drafts.length - 1]?.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, height: window.innerHeight, last: last?.bottom }
    })
    check(near(place.bottom, place.height), `${at}: the bar is pinned at the bottom`)
    check(
      place.last !== undefined && place.last <= place.top + 0.5,
      `${at}: the last draft ends above the bar (${String(Math.round(place.last ?? 0))}px, the bar at ${String(Math.round(place.top))}px)`,
    )
    await touchSizes(page, at, '[data-slot="save-bar"] button', "the bar's buttons")
  } else {
    const top = await page.evaluate(() => {
      window.scrollTo(0, 600)
      return document.querySelector('[data-slot="save-bar"]')?.getBoundingClientRect().top
    })
    check(near(top ?? -1, TOP_BAR), `${at}: the bar stays under the top bar (${String(top)}px)`)
    await page.evaluate(() => {
      window.scrollTo(0, 0)
    })
  }
  await shot(page, `kit-${view}-${String(size.width)}-${theme}`)
  await page.close()
}

async function checkPanel(page, at, label, phone) {
  const button = page.getByRole('button', { name: label, exact: true })
  await button.click()
  const panel = page.getByRole('dialog', { name: label })
  await panel.waitFor()
  await page.waitForTimeout(500)
  const rect = await panel.boundingBox()
  const view = page.viewportSize()
  if (rect && view) {
    const where = phone
      ? near(rect.y + rect.height, view.height, 2)
      : label === 'So far'
        ? near(rect.x + rect.width, view.width, 2)
        : near(rect.x, 0, 2)
    check(
      where,
      `${at}: ${label} opens ${phone ? 'from the bottom' : label === 'So far' ? 'from the right' : 'from the left'}`,
    )
  } else {
    check(false, `${at}: ${label} opens`)
  }
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await page.waitForTimeout(300)
  check(
    await button.evaluate((element) => element === document.activeElement),
    `${at}: Esc closes ${label} and the focus is back on its button`,
  )
}

async function checkMeeting(browser, size, theme) {
  const at = `meeting ${String(size.width)}x${String(size.height)} ${theme}`
  const page = await browser.newPage({ viewport: size, colorScheme: theme })
  await open(page, 'meeting', theme)
  const phone = size.width < 640
  const wide = size.width >= 1280
  const bar = page.locator('[data-slot="meeting-bar"]')
  const glass = await bar.evaluate((element) => getComputedStyle(element).backdropFilter)
  check(glass.includes('blur'), `${at}: the top bar is on the bar's glass (${glass})`)
  const columns = await page.evaluate(() => {
    const box = (query) => document.querySelector(query)?.getBoundingClientRect() ?? null
    return {
      nav: box('nav[aria-label="Agenda"]'),
      main: box('[data-slot="meeting-main"]'),
      aside: box('aside'),
      name: Number.parseFloat(
        getComputedStyle(document.querySelector('[data-slot="kit-project-name"]')).fontSize,
      ),
    }
  })
  check(columns.name === 36, `${at}: the project's name is 36px (${String(columns.name)})`)
  if (wide) {
    const { nav, main, aside } = columns
    check(
      nav !== null &&
        main !== null &&
        aside !== null &&
        near(nav.top, main.top) &&
        near(main.top, aside.top) &&
        nav.right <= main.left &&
        main.right <= aside.left,
      `${at}: three columns, the agenda, the project and So far`,
    )
    check(
      (await page.getByRole('button', { name: 'Agenda', exact: true }).count()) === 0,
      `${at}: the agenda isn't behind a button`,
    )
  } else {
    check(
      columns.nav === null && columns.aside === null,
      `${at}: one column, the agenda and So far behind the top bar`,
    )
  }
  fits(await measure(page), at)
  if (!wide && theme === 'light') {
    await checkPanel(page, at, 'Agenda', phone)
    await checkPanel(page, at, 'So far', phone)
  }
  if (phone) {
    const height = await bar.evaluate((element) => element.getBoundingClientRect().height)
    check(height <= 80, `${at}: the top bar is one line (${String(Math.round(height))}px)`)
    await touchSizes(
      page,
      at,
      '[data-slot="meeting-bar"] a, [data-slot="meeting-bar"] button',
      "the top bar's buttons",
    )
    const end = await page.evaluate(() => {
      const head = document.querySelector('[data-slot="meeting-head"]')
      const button = head?.querySelector('button')
      return head && button
        ? { head: head.getBoundingClientRect().width, button: button.getBoundingClientRect().width }
        : null
    })
    check(end !== null && near(end.head, end.button), `${at}: End meeting is the whole width`)
  }
  await shot(page, `kit-meeting-${String(size.width)}-${theme}`)
  await page.close()
}

/** With reduced transparency, every glass on the kit's views is solid. */
async function checkSolid(browser, theme) {
  const at = `reduced transparency 1440 ${theme}`
  const page = await browser.newPage({ viewport: SIZES[3], colorScheme: theme })
  const session = await page.context().newCDPSession(page)
  await open(page, 'projects', theme)
  const tile = () =>
    page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.backgroundColor = 'var(--card)'
      document.body.append(probe)
      const card = getComputedStyle(probe).backgroundColor
      probe.remove()
      const style = getComputedStyle(
        document.querySelector('[data-slot="tile-row"] [data-slot="tile"]'),
      )
      return { card, fill: style.backgroundColor, edge: style.boxShadow }
    })
  const glassy = await tile()
  check(glassy.fill !== glassy.card, `${at}: the tiles are on the faint glass by default`)
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  })
  const emulated = await page.evaluate(
    () => window.matchMedia('(prefers-reduced-transparency: reduce)').matches,
  )
  if (!emulated) {
    console.log(`skip  ${at}: this Chromium can't ask for reduced transparency`)
    await page.close()
    return
  }
  const solid = await tile()
  check(
    solid.fill === solid.card && solid.edge === 'none',
    `${at}: the tiles are the solid card, with no edge`,
  )
  for (const view of ['status', 'meeting']) {
    await page.goto(`${base}${PAGE}?view=${view}&theme=${theme}`)
    await page.locator(READY[view]).first().waitFor()
    const filter = await page
      .locator(view === 'status' ? '[data-slot="save-bar"]' : '[data-slot="meeting-bar"]')
      .evaluate((element) => getComputedStyle(element).backdropFilter)
    check(
      filter === 'none',
      `${at}: the ${view === 'status' ? 'save bar' : "meeting's top bar"} is solid (${filter})`,
    )
  }
  await page.close()
}

const browser = await chromium.launch()
try {
  // The first visit makes Vite gather the page's packages, and it may reload the page once.
  {
    const page = await browser.newPage()
    for (const view of Object.keys(READY)) {
      await page.goto(`${base}${PAGE}?view=${view}`)
      await page.locator(READY[view]).first().waitFor({ timeout: 90_000 })
      await page.waitForTimeout(1_500)
    }
    await page.close()
  }
  for (const theme of THEMES) {
    for (const size of SIZES) {
      await checkProjects(browser, size, theme)
      await checkStatus(browser, size, theme, false)
      await checkStatus(browser, size, theme, true)
      await checkMeeting(browser, size, theme)
    }
    await checkMeeting(browser, SMALL_LAPTOP, theme)
    await checkProjects(browser, SMALLEST_LAPTOP, theme)
    await checkSolid(browser, theme)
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
