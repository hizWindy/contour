/**
 * PLAN-V38 T5-3's browser check: the Strategy meeting's Actions page (choice 29, "Screen sizes"),
 * with T6-5's head starts, and PLAN-V40 T6-4's search and project names (choices 43 and 44).
 *
 *   node scripts/strategy-actions.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/strategy-actions.js   # and a screenshot of each size and theme
 *
 * It builds the website, serves the build on a free port and opens /strategy-meeting/actions in
 * Chromium: the real page, in the app's own frame, as people get it. There is no backend: every
 * API call is answered here, from the tests' made-up actions
 * (`src/apps/strategy-meeting/actions/fixtures.ts`), which change as a tick, an Undo, a bulk
 * button or Send the invite changes them, and which a search narrows as the server does; a
 * project's panel is answered from the Key projects fixtures. The server's own `/api` proxy points
 * at a closed port while it runs. On the tests' day (Thursday 17 December 2026, Melbourne time),
 * at 360, 390, 768, 1024, 1280 and 1440px wide, in light and dark, it checks:
 *
 * 1. nothing scrolls sideways and nothing is cut off: Mine's To do now, then Everyone's To do now,
 *    Later and Done;
 * 2. the four tiles, in order, on the faint glass: Late, Due this week, Looks done and Done on
 *    time; and To do now as Late, then Due this week;
 * 3. each action's shape, by its list's box: a card on a phone, two lines on a tablet, and one row
 *    on a laptop (at 1024 with the side menu open too), with Everyone's owner in its place;
 * 4. on a phone and a tablet (touch): Mine and Everyone are one switch on one line, and every
 *    button, tick, tab and switch is 44px or more each way (a tick by what you can hit);
 * 5. by keyboard alone, at 390 and 1440: "Skip to the page", a tick (its row leaves, the focus
 *    moves on), its Undo from the toast (Alt+T), then Everyone and "Close both", with its confirm,
 *    and that Undo too. Each sends what it should, and nothing else;
 * 6. on Done, an action ticked before its minutes went says the send makes its HubSpot task, then
 *    ticks it done;
 * 7. the head starts (T6-5), at 375x667 (a short phone) and each size above, in light and dark:
 *    each pop-up (the call prep, the email, a teammate's free times, and the owner's free times to
 *    send, then in the hold's 5 seconds) is a sheet from the bottom on a phone and a dialog in the
 *    middle wider, fits the screen, has nothing cut off and its buttons in view, and on touch each
 *    button, link and free time is 44px or more each way. Only the sender reads what Send the
 *    invite does, and opening them sends nothing;
 * 8. and by keyboard alone, at 390 and 1440: the email's pop-up opens from its line, the focus
 *    starts on "Copy the email", which copies, and Esc gives the focus back, with nothing sent;
 *    then, as the owner, a free time picked with the arrows, "Send the invite" and its Undo (nothing
 *    sent), then again: after 5 seconds one invite goes, the row leaves and the focus moves on;
 * 9. the search (PLAN-V40 choice 44), at 1440, 1280, 390 and 360px, in light and dark: the box is
 *    over the tabs; typing asks the server once for the whole word; the page says "Showing N of M
 *    actions." with "Show all", and each tab says how many it found; the tiles and the switch
 *    count as before; `?q=` is in the address and a reload keeps it; a search with no match says
 *    so; "Show all" clears the search and takes the focus to the box; nothing scrolls sideways or
 *    is cut off, and on a phone every control is 44px or more each way;
 * 10. a project's name (choice 43), at the same sizes: it is a button that opens the project's
 *    panel in place (a sheet on a phone), with the project in the address, the four tabs on one
 *    row and no Previous and Next; the panel fits the screen; Esc closes it (on a phone, Back),
 *    and the focus goes back to the name. Nothing is sent;
 * 11. and both by keyboard alone, at 390 and 1440: Tab reaches the box, the keys search, Tab
 *    reaches a project's name, Enter opens the panel, Esc gives the focus back, and Enter on
 *    "Show all" lands in the box.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Made-up names
 * only, and nothing is sent anywhere: an API call it doesn't know gets a 404 here, and is listed.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build, createServer, preview } from 'vite'

// Playwright is installed for the whole machine, not in this project: Node's own lookup finds it.
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const ROOT = resolve(import.meta.dirname, '..')
const SHOTS = process.env.SHOTS ?? null
const ADDRESS = 'strategy-meeting/actions'
const ACTIONS = '/strategy-meeting/actions'
const SIZES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  // The smallest laptop, or a tablet on its side: its side menu is open, so the list's box is
  // 720px, just over the one-row shape's 704px.
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]
/** The page's own layout: a small phone too. */
const LAYOUT_SIZES = [{ width: 360, height: 740 }, ...SIZES]
const KEYBOARD_SIZES = [SIZES[0], SIZES[4]]
/** PLAN-V40 Part 6's sizes for the search and a project's name: two laptops and two phones. */
const SEARCH_SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]
const PROJECTS = '/strategy-meeting/projects'
const THEMES = ['light', 'dark']
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }
/** The tests' day. */
const NOW = new Date('2026-12-17T09:00:00+11:00')
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
const TILES = ['late', 'week', 'looks-done', 'on-time']

/** A row's shape by its list's box: a card under 36rem, two lines from 36rem, one row from 44rem. */
const shapeOf = (box) => (box < 576 ? 'card' : box < 704 ? 'lines' : 'row')

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const near = (a, b, by = 1.5) => Math.abs(a - b) <= by

// The made-up actions, read from the source by Vite (no port, no page).
const source = await createServer({
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
})
const fx = await source.ssrLoadModule('/src/apps/strategy-meeting/actions/fixtures.ts')
// The Key projects fixtures: what a project's panel reads when a name opens it.
const projectFx = await source.ssrLoadModule('/src/apps/strategy-meeting/projects/fixtures.ts')

// The website as people get it: built, then served.
const OUT = join(tmpdir(), 'contour-strategy-actions-check')
await build({ root: ROOT, logLevel: 'error', build: { outDir: OUT, emptyOutDir: true } })
const server = await preview({
  root: ROOT,
  logLevel: 'error',
  build: { outDir: OUT },
  preview: { host: '127.0.0.1', port: 5306, strictPort: false },
})
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5306/'

/**
 * Who is signed in: Sam Sample with the Strategy meeting's tick, and the Run tick when asked; or
 * Alex Sample (`alex`), whose site walk has the free times, with the Book meetings in Outlook tick.
 */
function signedIn(run, alex = false) {
  const person = alex ? fx.ALEX : fx.SAM
  const ticks = run ? ['strategy_meeting.join', 'strategy_meeting.run'] : ['strategy_meeting.join']
  return {
    auth_required: true,
    user: {
      id: person.id,
      email: alex ? 'alex@example.test' : 'sam@example.test',
      username: alex ? 'alex' : 'sam',
      name: person.name,
      position: null,
      role: 'staff',
      hubspot: 'linked',
      apps: ['strategy_meeting'],
      features: alex ? [...ticks, 'calendar.book'] : ticks,
    },
    session: null,
    platform_admin_name: 'Al Sample',
    first_sign_in: false,
  }
}

/** Calls the page made that this check doesn't answer, across every page: listed at the end. */
const unanswered = new Set()

/**
 * Answers the website's API calls from one made-up server (`fixtures.ts`): who is signed in, the
 * lists (narrowed by `q`, as the server does), the task check, each change, several at once and
 * Send the invite; and, for a project's name, the Key projects list and that project's panel, its
 * actions and its meetings. Each change is kept in `sent`, each list read's search in `searches`
 * and each read of a project in `panels`.
 */
function serve(page, { run = false, alex = false } = {}) {
  const state = fx.actionsState({ canRun: run, me: alex ? fx.ALEX.id : fx.SAM.id })
  const sent = []
  const searches = []
  const panels = []
  const me = signedIn(run, alex)
  // The projects the actions name, as Key projects has them: one a project, by its id.
  const projects = new Map()
  for (const action of state.rows) {
    if (!action.project_id || projects.has(action.project_id)) continue
    projects.set(
      action.project_id,
      projectFx.strategyProject({
        id: action.project_id,
        company_name: action.company,
        deal_name: action.project ?? 'A project',
      }),
    )
  }
  void page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    const problem = ({ status, code, title, detail }) =>
      json({ title, status, detail, code, request_id: 'T5-3' }, status)
    if (path === '/auth/me') return json(me)
    if (path === ACTIONS && request.method() === 'GET') {
      const view = url.searchParams.get('view') === 'everyone' ? 'everyone' : 'mine'
      const tab = url.searchParams.get('tab')
      const q = url.searchParams.get('q') ?? ''
      searches.push(q)
      return json(fx.pageOf(state, view, tab === 'later' || tab === 'done' ? tab : 'now', q))
    }
    if (path === PROJECTS && request.method() === 'GET') {
      return json(projectFx.keyProjects({ projects: [...projects.values()] }))
    }
    const past = /^\/strategy-meeting\/projects\/([^/]+)\/(actions|meetings)$/.exec(path)
    const pastOf = past ? projects.get(past[1]) : undefined
    if (pastOf && request.method() === 'GET') {
      panels.push(`${past[1]}/${past[2]}`)
      if (past[2] === 'actions') return json(projectFx.projectActions(pastOf))
      return json(projectFx.projectMeetings(pastOf, 2, Number(url.searchParams.get('limit') ?? 50)))
    }
    const panel = /^\/strategy-meeting\/projects\/([^/]+)$/.exec(path)
    const panelOf = panel ? projects.get(panel[1]) : undefined
    if (panelOf && request.method() === 'GET') {
      panels.push(panel[1])
      return json(projectFx.projectPanel(panelOf))
    }
    if (path === `${ACTIONS}/check` && request.method() === 'POST') return json(fx.checked())
    if (path === `${ACTIONS}/bulk` && request.method() === 'POST') {
      const body = request.postDataJSON()
      sent.push(`POST /bulk ${String(body.change)} ${String(body.ids.length)}`)
      return json(fx.changeManyOn(state, body.change, body.ids))
    }
    const invite = /^\/strategy-meeting\/actions\/([^/]+)\/invite$/.exec(path)
    if (invite && request.method() === 'POST') {
      const body = request.postDataJSON()
      sent.push(`POST /${invite[1]}/invite ${String(body.starts_at)}`)
      const answer = fx.inviteOn(state, invite[1], body.starts_at)
      return 'status' in answer ? problem(answer) : json(answer)
    }
    const one = /^\/strategy-meeting\/actions\/([^/]+)\/(done|close|reopen|not-yet)$/.exec(path)
    if (one && request.method() === 'POST') {
      sent.push(`POST /${one[1]}/${one[2]}`)
      const answer = fx.changeOn(state, one[1], one[2])
      return 'status' in answer ? problem(answer) : json(answer)
    }
    unanswered.add(`${request.method()} ${path}`)
    return problem({ status: 404, code: null, title: 'Not found', detail: 'Not in this check.' })
  })
  return { state, sent, searches, panels }
}

async function newPage(browser, size, theme, extra = {}) {
  const touch = size.width < 1024
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    colorScheme: theme,
    isMobile: touch,
    hasTouch: touch,
    ...extra,
  })
  if (theme === 'dark') {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  await page.clock.setFixedTime(NOW)
  return page
}

async function open(page, search = '', timeout = 60_000) {
  await page.goto(`${base}${ADDRESS}${search}`)
  await page.getByRole('heading', { level: 1, name: 'Actions' }).waitFor({ timeout })
  await page.locator('[data-slot="action-list"]').first().waitFor({ timeout })
  // The splash (`src/pwa/splash/`) plays each time the website opens, up to 2.35s, and then goes.
  await page.locator('#splash').waitFor({ state: 'detached', timeout })
  await page.evaluate(() => document.fonts.ready)
  // The page fades in, and the tiles come with it.
  await page.waitForTimeout(500)
}

/**
 * Saves the whole page. In Chromium a whole-page shot turns the touch emulation off for the rest of
 * the page (`pointer: coarse` stops matching), so each page is measured first and shot last.
 */
async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(100)
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/**
 * Sideways scroll, anything past the screen's edge or cut inside its box, and (on touch) every
 * control under 44px each way. A control's room counts what its invisible `::after` adds, as a
 * tick's does. Words only for screen readers, and a row that is leaving, are left out.
 */
function measure(page, taps) {
  return page.evaluate(
    ({ taps, tap }) => {
      const width = document.documentElement.clientWidth
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      const room = (element) => {
        const rect = element.getBoundingClientRect()
        const after = getComputedStyle(element, '::after')
        if (after.content === 'none' || after.position !== 'absolute') return rect
        const style = getComputedStyle(element)
        const px = (value) => Number.parseFloat(value) || 0
        const inner = {
          left: rect.left + px(style.borderLeftWidth),
          top: rect.top + px(style.borderTopWidth),
          right: rect.right - px(style.borderRightWidth),
          bottom: rect.bottom - px(style.borderBottomWidth),
        }
        return {
          width: Math.max(
            rect.width,
            inner.right - px(after.right) - (inner.left + px(after.left)),
          ),
          height: Math.max(
            rect.height,
            inner.bottom - px(after.bottom) - (inner.top + px(after.top)),
          ),
        }
      }
      const cut = []
      const small = []
      for (const element of document.querySelectorAll('#root *')) {
        if (element.closest('.sr-only, [inert]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width <= 1 || rect.height <= 1) continue
        const clips = ['hidden', 'clip'].includes(getComputedStyle(element).overflowX)
        if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'main button, main [role=tab], main [role=radio], main [role=checkbox], main a[data-slot=button]',
        )
        if (taps && control) {
          const { width: wide, height: tall } = room(element)
          if (wide < tap - 0.5 || tall < tap - 0.5)
            small.push(
              `${named(element)} is ${String(Math.round(wide))}x${String(Math.round(tall))}`,
            )
        }
      }
      return {
        sideways: document.documentElement.scrollWidth > window.innerWidth,
        cut,
        small,
      }
    },
    { taps, tap: TAP },
  )
}

function report(fit, at, taps) {
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every button, tick, tab and switch is ${String(TAP)}px or more each way ${fit.small.slice(0, 4).join('; ')}`,
    )
  }
}

/** The tile row: each tile's name and place, and whether it is on the faint glass. */
function tiles(page) {
  return page.evaluate(() => {
    const row = document.querySelector('[data-slot="tile-row"]')
    const probe = document.createElement('div')
    probe.style.backgroundColor = 'var(--card)'
    document.body.append(probe)
    const card = getComputedStyle(probe).backgroundColor
    probe.remove()
    const tile = row?.querySelector('[data-slot="tile"]')
    return {
      names: [...(row?.children ?? [])].map((child) => child.getAttribute('data-tile')),
      glass: tile ? getComputedStyle(tile).backgroundColor !== card : false,
    }
  })
}

/** The first row of the first list: its list's box, and each part's place. */
function firstRow(page) {
  return page.evaluate(() => {
    const list = document.querySelector('[data-slot="action-list"]')
    const row = list?.querySelector('[data-action-row]')
    const place = (part) => {
      const element = row?.querySelector(`[data-part="${part}"]`)
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
    }
    return {
      box: list ? list.getBoundingClientRect().width : 0,
      what: place('what'),
      from: place('from'),
      owner: place('owner'),
      mark: place('mark'),
    }
  })
}

/** The shape a row takes, measured: what sits beside what, and what sits under it. */
function checkShape(row, at, everyone) {
  const shape = shapeOf(row.box)
  const { what, from, owner, mark } = row
  const box = `${String(Math.round(row.box))}px`
  if (!what || !from || !mark || (everyone && !owner)) {
    check(false, `${at}: a row shows its parts`)
    return shape
  }
  const middle = (part) => (part.top + part.bottom) / 2
  if (shape === 'card') {
    check(
      mark.top >= from.bottom - 0.5 && mark.left < what.right,
      `${at}: a card (its list ${box}), the date mark under where it is from`,
    )
    if (everyone) {
      check(
        near(middle(owner), middle(mark), 2) && owner.right <= mark.left + 0.5,
        `${at}: on a card, the owner and the date mark share a line`,
      )
    }
  } else if (shape === 'lines') {
    check(
      near(mark.top, what.top) && mark.left >= what.right - 0.5 && from.top >= what.bottom - 0.5,
      `${at}: two lines (its list ${box}), the action and its date mark, then where it is from`,
    )
    if (everyone) {
      check(
        owner.top >= what.bottom - 0.5 && owner.left >= from.right - 0.5,
        `${at}: on two lines, the owner beside where it is from`,
      )
    }
  } else {
    check(
      near(mark.top, what.top) && mark.left >= what.right - 0.5,
      `${at}: one row (its list ${box}), the date mark in its own column`,
    )
    if (everyone) {
      check(
        near(owner.top, what.top) &&
          owner.left >= what.right - 0.5 &&
          mark.left >= owner.right - 0.5,
        `${at}: on one row, the owner between the action and its date mark`,
      )
    }
  }
  return shape
}

/** Mine and Everyone: one switch, its two options on one line. */
async function checkSwitch(page, at) {
  const switches = page.getByRole('radiogroup', { name: 'Whose actions' })
  const count = await switches.count()
  const radios = await page.getByRole('radio').evaluateAll((elements) =>
    elements.map((element) => ({
      words: (element.textContent ?? '').trim(),
      top: element.getBoundingClientRect().top,
    })),
  )
  check(
    count === 1 &&
      radios.length === 2 &&
      radios[0].words.startsWith('Mine') &&
      radios[1].words.startsWith('Everyone') &&
      near(radios[0].top, radios[1].top),
    `${at}: Mine and Everyone are one switch, on one line (${radios.map((radio) => radio.words).join(', ')})`,
  )
}

async function toView(page, name) {
  await page.getByRole('radio', { name: new RegExp(`^${name}`) }).click()
  if (name === 'Everyone') {
    await page.locator('[data-action-row] [data-part="owner"]').first().waitFor()
  } else {
    await page
      .locator('[data-action-row] [data-part="owner"]')
      .first()
      .waitFor({ state: 'detached' })
  }
  await page.waitForTimeout(400)
}

async function toTab(page, name) {
  await page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()
  await page.waitForFunction(
    (wanted) =>
      document
        .querySelector('[data-actions-tabs] [role="tab"][aria-selected="true"]')
        ?.textContent?.startsWith(wanted) === true,
    name,
  )
  await page.locator('[role="tabpanel"]:not([hidden]) [data-slot="action-list"]').first().waitFor()
  await page.waitForTimeout(400)
}

async function checkLayout(browser, size, theme) {
  const at = `${String(size.width)}x${String(size.height)} ${theme}`
  const touch = size.width < 1024
  const page = await newPage(browser, size, theme)
  serve(page)
  await open(page)
  const took = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  check(took === theme, `${at}: the page is ${theme} (${String(took)})`)

  // Mine, To do now.
  const tileRow = await tiles(page)
  check(
    JSON.stringify(tileRow.names) === JSON.stringify(TILES),
    `${at}: the four tiles, in order (${tileRow.names.join(', ')})`,
  )
  check(tileRow.glass, `${at}: the tiles are on the faint glass`)
  const parts = await page.evaluate(() =>
    [...document.querySelectorAll('[role="tabpanel"] section[data-slot]')].map((section) =>
      section.getAttribute('data-slot'),
    ),
  )
  check(
    JSON.stringify(parts) === JSON.stringify(['late', 'this-week']),
    `${at}: To do now is Late, then Due this week (${parts.join(', ')})`,
  )
  const mineShape = checkShape(await firstRow(page), `${at} Mine`, false)
  report(await measure(page, touch), `${at} Mine`, touch)
  if (touch) await checkSwitch(page, at)
  const expected = size.width < 640 ? 'card' : size.width < 1024 ? 'lines' : 'row'
  const shapeWords = { card: 'a card', lines: 'two lines', row: 'one row' }
  check(mineShape === expected, `${at}: a row is ${shapeWords[expected]}`)

  // Everyone, To do now, then Later and Done.
  await toView(page, 'Everyone')
  checkShape(await firstRow(page), `${at} Everyone`, true)
  report(await measure(page, touch), `${at} Everyone`, touch)
  for (const tab of ['Later', 'Done']) {
    await toTab(page, tab)
    report(await measure(page, touch), `${at} Everyone, ${tab}`, touch)
  }
  // Done before the minutes went: the server's line says what the send does.
  const doneLine = (
    (await page
      .locator('[data-action-row]', { hasText: fx.DONE_BEFORE_MINUTES })
      .locator('[data-slot="task-not-made"]')
      .textContent()) ?? ''
  ).trim()
  check(
    doneLine === fx.NO_TASK_DONE_WORDS,
    `${at}: a done action with no task yet says the minutes make it, then tick it (${doneLine})`,
  )

  // The shots, last (see `shot`): Done, then To do now under Everyone, then under Mine.
  if (SHOTS) {
    const name = `actions-${String(size.width)}-${theme}`
    await shot(page, `${name}-done`)
    await toTab(page, 'To do now')
    await shot(page, `${name}-everyone`)
    await toView(page, 'Mine')
    await shot(page, `${name}-mine`)
  }
  await page.close()
}

/** What has the focus: a tick, a row, a tab, a button, as words. */
function focused(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return { what: 'nothing', row: null }
    return {
      what: element.matches('[data-action-tick]')
        ? 'tick'
        : element.matches('[data-action-row]')
          ? 'row'
          : element.getAttribute('role') === 'tab'
            ? 'tab'
            : element.tagName.toLowerCase(),
      row: element.closest('[data-action-row]')?.getAttribute('data-action-row') ?? null,
      words: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 60),
      selected: element.getAttribute('aria-selected'),
    }
  })
}

/** Presses Tab (or Shift+Tab) until the focus is on what `test` says, at most `most` times. */
async function tabUntil(page, test, most = 80, back = false) {
  for (let presses = 0; presses < most; presses += 1) {
    if (await page.evaluate(test)) return true
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab')
  }
  return page.evaluate(test)
}

/** Alt+T, Sonner's own keys to the toasts, then Tab to the newest toast's Undo, and Enter. */
async function undoByKeyboard(page) {
  await page.keyboard.press('Alt+KeyT')
  const reached = await tabUntil(
    page,
    () =>
      document.activeElement?.closest('[data-sonner-toast]') !== null &&
      document.activeElement?.textContent?.trim() === 'Undo',
    8,
  )
  if (reached) await page.keyboard.press('Enter')
  return reached
}

const rowThere = (page, id) => page.locator(`[data-action-row="${id}"]`).count()

async function checkKeyboard(browser, size) {
  const at = `keyboard ${String(size.width)}`
  const page = await newPage(browser, size, 'light')
  const { sent } = serve(page, { run: true })
  await open(page)

  // "Skip to the page", then Tab to the first tick: Mine's late action.
  await page.keyboard.press('Tab')
  const skip = await focused(page)
  check(skip.words === 'Skip to the page', `${at}: the first Tab is "Skip to the page"`)
  await page.keyboard.press('Enter')
  const ticked = await tabUntil(page, () => document.activeElement?.matches('[data-action-tick]'))
  const before = await focused(page)
  check(ticked && before.row !== null, `${at}: Tab reaches a tick (${String(before.words)})`)
  if (!ticked || !before.row) {
    await page.close()
    return
  }

  // Space ticks it: the row leaves, and the focus moves on to the next.
  await page.keyboard.press('Space')
  await page.waitForTimeout(600)
  const after = await focused(page)
  check((await rowThere(page, before.row)) === 0, `${at}: the ticked action leaves its list`)
  check(
    after.what === 'tick' || after.what === 'row',
    `${at}: the focus moves on to the next action (${after.what}, ${String(after.words)})`,
  )
  check(
    sent.join(' | ') === `POST /${before.row}/done`,
    `${at}: the tick sends Done, once (${sent.join(' | ')})`,
  )
  const toast = await page.locator('[data-sonner-toast]').first().textContent()
  check(
    toast?.includes('Ticked:') === true,
    `${at}: a toast says what was ticked (${String(toast)})`,
  )

  // Its Undo, from the toast.
  check(await undoByKeyboard(page), `${at}: Alt+T and Tab reach the toast's Undo`)
  await page.waitForTimeout(600)
  check((await rowThere(page, before.row)) === 1, `${at}: Undo puts the action back`)
  check(
    sent.at(-1) === `POST /${before.row}/reopen`,
    `${at}: Undo sends Open again (${String(sent.at(-1))})`,
  )

  // Everyone, by the switch's arrow keys, then "Close both" on the Late tile, and its confirm.
  const onSwitch = await tabUntil(
    page,
    () => document.activeElement?.getAttribute('role') === 'radio',
    80,
    true,
  )
  check(onSwitch, `${at}: Shift+Tab reaches Mine and Everyone`)
  await page.keyboard.press('ArrowRight')
  await page.locator('[data-action-row] [data-part="owner"]').first().waitFor()
  await page.waitForTimeout(400)
  const onClose = await tabUntil(
    page,
    () => document.activeElement?.textContent?.trim() === 'Close both',
  )
  check(onClose, `${at}: Tab reaches "Close both"`)
  const replaced = [fx.actionId(1), fx.actionId(2)]
  await page.keyboard.press('Enter')
  const dialog = page.locator('[data-slot="confirm-many"]')
  await dialog.waitFor()
  await page.waitForTimeout(400)
  const asked = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return {
      words: element.textContent ?? '',
      items: element.querySelectorAll('li').length,
      inside:
        rect.top >= -0.5 &&
        rect.left >= -0.5 &&
        rect.bottom <= window.innerHeight + 0.5 &&
        rect.right <= window.innerWidth + 0.5,
    }
  })
  check(
    asked.items === 2 && asked.inside,
    `${at}: the confirm names both actions, and fits the screen`,
  )
  const onConfirm = await tabUntil(
    page,
    () =>
      document.activeElement?.closest('[data-slot="confirm-many"]') !== null &&
      document.activeElement?.textContent?.trim() === 'Close both',
    6,
  )
  check(onConfirm, `${at}: Tab reaches the confirm's "Close both"`)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  const gone = await Promise.all(replaced.map((id) => rowThere(page, id)))
  check(
    gone.every((count) => count === 0),
    `${at}: both replaced actions leave the list`,
  )
  check(sent.at(-1) === 'POST /bulk close 2', `${at}: one bulk close of 2 (${String(sent.at(-1))})`)
  const landed = await focused(page)
  check(
    landed.what === 'tab' && landed.selected === 'true',
    `${at}: the focus lands on the open tab (${landed.what}, ${String(landed.words)})`,
  )
  check(await undoByKeyboard(page), `${at}: the bulk's Undo is reached by keyboard`)
  await page.waitForTimeout(800)
  const back = await Promise.all(replaced.map((id) => rowThere(page, id)))
  check(
    back.every((count) => count === 1),
    `${at}: Undo puts both back`,
  )
  check(
    sent.at(-1) === 'POST /bulk reopen 2',
    `${at}: Undo sends one bulk Open again (${String(sent.at(-1))})`,
  )
  check(sent.length === 4, `${at}: four changes in all, no more (${sent.join(' | ')})`)
  report(await measure(page, size.width < 1024), `${at} after`, size.width < 1024)
  await page.close()
}

/** The head starts' sizes: a short phone too, where the sheet's buttons must stay in view. */
const HEAD_SIZES = [{ width: 375, height: 667 }, ...SIZES]

/** A row's head start line: the button that opens its pop-up. */
const headLine = (page, n) =>
  page.locator(`[data-action-row="${fx.actionId(n)}"] [data-slot="head-start-line"]`)

/** Waits for a pop-up's own motion (its fade, or its slide from the bottom) to end. */
async function settle(page) {
  await page.getByRole('dialog').evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => null)),
    ),
  )
  await page.waitForTimeout(150)
}

async function openHead(page, n) {
  await headLine(page, n).click()
  await page.getByRole('dialog').waitFor()
  await settle(page)
  return page.getByRole('dialog')
}

async function closeHead(page) {
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
}

/**
 * A pop-up, measured in its own box: where it sits, its kind, its buttons in view, anything past
 * its edge, cut, or scrolling sideways in it, and (on touch) each button, link and free time under
 * 44px each way. Words only for screen readers are left out.
 */
function measurePop(page, taps) {
  return page.getByRole('dialog').evaluate(
    (box, { taps, tap }) => {
      const view = { width: document.documentElement.clientWidth, height: window.innerHeight }
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      const edge = box.getBoundingClientRect()
      const foot = box.querySelector('[data-slot="head-start-actions"]')?.getBoundingClientRect()
      const cut = []
      const small = []
      for (const element of box.querySelectorAll('*')) {
        if (element.closest('.sr-only')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width <= 1 || rect.height <= 1) continue
        if (rect.right > edge.right + 1 || rect.left < edge.left - 1)
          cut.push(`${named(element)} runs past its edge`)
        else if (
          getComputedStyle(element).overflowX !== 'visible' &&
          element.scrollWidth > element.clientWidth + 1
        )
          cut.push(`${named(element)} is cut off, or scrolls sideways`)
        if (taps && element.matches('button, a, [role=radio]')) {
          if (rect.width < tap - 0.5 || rect.height < tap - 0.5)
            small.push(
              `${named(element)} is ${String(Math.round(rect.width))}x${String(Math.round(rect.height))}`,
            )
        }
      }
      const kindOf = box.matches('[data-slot="head-start"]')
        ? box
        : box.querySelector('[data-slot="head-start"]')
      return {
        kind: kindOf?.getAttribute('data-kind') ?? null,
        sheet: box.matches('[data-slot="bottom-sheet"]'),
        inside:
          edge.top >= -0.5 &&
          edge.left >= -0.5 &&
          edge.right <= view.width + 0.5 &&
          edge.bottom <= view.height + 0.5,
        onBottom: Math.abs(view.height - edge.bottom) <= 1,
        centred: Math.abs(edge.left - (view.width - edge.right)) <= 2,
        foot:
          foot !== undefined &&
          foot.top >= edge.top - 0.5 &&
          foot.bottom <= Math.min(edge.bottom, view.height) + 0.5,
        cut,
        small,
      }
    },
    { taps, tap: TAP },
  )
}

function popReport(fit, at, kind, phone, taps) {
  check(fit.kind === kind, `${at}: the pop-up is the ${kind} head start (${String(fit.kind)})`)
  check(
    phone ? fit.sheet && fit.onBottom : !fit.sheet && fit.centred,
    `${at}: ${phone ? 'a sheet from the bottom' : 'a dialog in the middle'}`,
  )
  check(fit.inside, `${at}: it fits the screen`)
  check(fit.foot, `${at}: its buttons are in view`)
  check(fit.cut.length === 0, `${at}: nothing in it is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: each button, link and free time is ${String(TAP)}px or more each way ${fit.small.slice(0, 4).join('; ')}`,
    )
  }
}

/** A pop-up's shot: the screen as it is (not the whole page, see `shot`), after its measure. */
async function popShot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/**
 * Each head start's pop-up: Sam's call prep (Mine), Jo's email and Alex's free times as a teammate
 * sees them (Everyone); then, as Alex, the free times to send, and in the 5 seconds of the hold.
 */
async function checkHeadStartLayout(browser, size, theme) {
  const at = `head starts ${String(size.width)}x${String(size.height)} ${theme}`
  const touch = size.width < 1024
  const phone = size.width < 640
  const name = `head-start-${String(size.width)}x${String(size.height)}-${theme}`
  const page = await newPage(browser, size, theme)
  const { sent } = serve(page)
  await open(page)
  const lines = await page.locator('[data-slot="head-start-line"]').count()
  check(lines === 1, `${at}: Mine shows one head start line, the call prep (${String(lines)})`)
  await openHead(page, 3)
  popReport(await measurePop(page, touch), `${at}, the call prep`, 'call', phone, touch)
  await popShot(page, `${name}-call`)
  await closeHead(page)

  await toView(page, 'Everyone')
  await openHead(page, 6)
  popReport(await measurePop(page, touch), `${at}, the email`, 'email', phone, touch)
  await popShot(page, `${name}-email`)
  await closeHead(page)
  await openHead(page, 7)
  popReport(await measurePop(page, touch), `${at}, a teammate's free times`, 'times', phone, touch)
  const teammate = await page.getByRole('dialog').evaluate((box) => ({
    radios: box.querySelectorAll('[role="radio"]').length,
    send: [...box.querySelectorAll('button')].some((one) => one.textContent === 'Send the invite'),
    why: box.querySelector('[data-slot="why-not"]')?.textContent ?? '',
    does: box.querySelector('[data-slot="invite-does"]') !== null,
  }))
  check(
    teammate.radios === 0 &&
      !teammate.send &&
      !teammate.does &&
      teammate.why.startsWith('Only Alex can send it'),
    `${at}: a teammate reads the times, and why only Alex can send it (${teammate.why})`,
  )
  await popShot(page, `${name}-times-teammate`)
  await closeHead(page)
  check(sent.length === 0, `${at}: opening them sends nothing (${sent.join(' | ')})`)
  await page.close()

  // Alex: the free times to send, then the hold's 5 seconds, and its Undo.
  const own = await newPage(browser, size, theme)
  const mine = serve(own, { alex: true })
  await open(own)
  await openHead(own, 7)
  popReport(await measurePop(own, touch), `${at}, the free times to send`, 'times', phone, touch)
  const does = await own
    .getByRole('dialog')
    .evaluate((box) => box.querySelector('[data-slot="invite-does"]')?.textContent ?? '')
  check(
    does.includes('Your Outlook sends the invite') && does.includes('logged in HubSpot'),
    `${at}: the sender reads what Send the invite does (${does})`,
  )
  await popShot(own, `${name}-times`)
  await own.getByRole('button', { name: 'Send the invite' }).click()
  await own.locator('[data-slot="invite-hold"]').waitFor()
  await own.waitForTimeout(500)
  popReport(await measurePop(own, touch), `${at}, in the hold`, 'times', phone, touch)
  await popShot(own, `${name}-hold`)
  await own.getByRole('button', { name: 'Undo' }).click()
  await own.getByRole('button', { name: 'Send the invite' }).waitFor()
  await closeHead(own)
  check(mine.sent.length === 0, `${at}: Undo, then Esc, sends nothing (${mine.sent.join(' | ')})`)
  await own.close()
}

/**
 * By keyboard alone: Jo's email copied from Everyone, as Sam; then Alex's free times, picked,
 * held, undone, and sent.
 */
async function checkHeadStartKeys(browser, size) {
  const at = `head start keys ${String(size.width)}`
  const page = await newPage(browser, size, 'light', {
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const { sent } = serve(page)
  await open(page)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await tabUntil(page, () => document.activeElement?.matches('[data-action-tick]'))
  const onSwitch = await tabUntil(
    page,
    () => document.activeElement?.getAttribute('role') === 'radio',
    80,
    true,
  )
  check(onSwitch, `${at}: Shift+Tab reaches Mine and Everyone`)
  await page.keyboard.press('ArrowRight')
  await page.locator('[data-action-row] [data-part="owner"]').first().waitFor()
  await page.waitForTimeout(400)
  const onEmail = await tabUntil(page, () =>
    document.activeElement?.matches('[data-slot="head-start-line"][data-kind="email"]'),
  )
  check(onEmail, `${at}: Tab reaches the email's line`)
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor()
  await settle(page)
  const start = await focused(page)
  check(
    start.words === 'Copy the email',
    `${at}: the focus starts on "Copy the email" (${String(start.words)})`,
  )
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByText('Copied').waitFor()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  const email = fx.allActions().find((one) => one.id === fx.actionId(6))?.head_start?.email
  check(
    email !== undefined && copied === `Subject: ${email.subject}\n\n${email.body}`,
    `${at}: Enter copies the subject and the email`,
  )
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  const back = await page.evaluate(
    () =>
      document.activeElement?.matches('[data-slot="head-start-line"][data-kind="email"]') === true,
  )
  check(back, `${at}: Esc closes it, and the focus is back on its line`)
  check(sent.length === 0, `${at}: the email is never sent (${sent.join(' | ')})`)
  await page.close()

  // Alex: the arrows pick Mon 21 Dec, Send the invite, Undo; then Send the invite again.
  const own = await newPage(browser, size, 'light')
  const mine = serve(own, { alex: true })
  await open(own)
  await own.keyboard.press('Tab')
  await own.keyboard.press('Enter')
  const onTimes = await tabUntil(own, () =>
    document.activeElement?.matches('[data-slot="head-start-line"][data-kind="times"]'),
  )
  check(onTimes, `${at}: Tab reaches the free times' line`)
  await own.keyboard.press('Enter')
  await own.getByRole('dialog').waitFor()
  await settle(own)
  const first = await focused(own)
  check(
    String(first.words).startsWith('Fri 18 Dec, 11:00 am'),
    `${at}: the focus starts on the picked time (${String(first.words)})`,
  )
  await own.keyboard.press('ArrowDown')
  await own.keyboard.press('Space')
  const picked = await own.evaluate(
    () =>
      document
        .querySelector('[role="dialog"] [role="radio"][aria-checked="true"]')
        ?.textContent?.trim() ?? '',
  )
  check(picked.startsWith('Mon 21 Dec, 2:00 pm'), `${at}: the arrows and Space pick (${picked})`)
  const onSend = await tabUntil(
    own,
    () => document.activeElement?.textContent?.trim() === 'Send the invite',
    4,
  )
  check(onSend, `${at}: Tab reaches "Send the invite"`)
  await own.keyboard.press('Enter')
  await own.locator('[data-slot="invite-hold"]').waitFor()
  const holding = await focused(own)
  check(
    holding.words === 'Undo',
    `${at}: the hold puts the focus on Undo (${String(holding.words)})`,
  )
  await own.waitForTimeout(500)
  await own.keyboard.press('Enter')
  await own.getByRole('button', { name: 'Send the invite' }).waitFor()
  const undone = await focused(own)
  check(
    undone.words === 'Send the invite',
    `${at}: after Undo, the focus is back on "Send the invite" (${String(undone.words)})`,
  )
  await own.waitForTimeout(5_200)
  check(mine.sent.length === 0, `${at}: Undo sends nothing (${mine.sent.join(' | ')})`)

  await own.keyboard.press('Enter')
  await own.locator('[data-slot="invite-hold"]').waitFor()
  await own.getByRole('dialog').waitFor({ state: 'detached', timeout: 15_000 })
  await own.waitForTimeout(600)
  check(
    mine.sent.join(' | ') === `POST /${fx.actionId(7)}/invite ${fx.FREE_TIMES[1].starts_at}`,
    `${at}: after 5 seconds, one invite for Mon 21 Dec (${mine.sent.join(' | ')})`,
  )
  check((await rowThere(own, fx.actionId(7))) === 0, `${at}: the action is done, and leaves`)
  const toast = await own.locator('[data-sonner-toast]').first().textContent()
  check(
    toast?.includes('Invite sent:') === true,
    `${at}: a toast says the invite went (${String(toast)})`,
  )
  const landed = await focused(own)
  check(
    landed.what === 'tab' || landed.what === 'tick' || landed.what === 'row',
    `${at}: the focus moves on (${landed.what}, ${String(landed.words)})`,
  )
  report(await measure(own, size.width < 1024), `${at} after`, size.width < 1024)
  await own.close()
}

// --- PLAN-V40 T6-4: the search, and a project's name ---------------------------------------------

/** The rows in sight: the open tab's, without a row on its way out. */
const rowsShown = (page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-action-row]')].filter(
        (row) => !row.closest('[inert]'),
      ).length,
  )
const searchBox = (page) => page.getByRole('searchbox', { name: 'Search actions' })
const searchLine = (page) =>
  page.locator('[role="tabpanel"]:not([hidden]) [data-slot="search-line"]')
const paramOf = (page, name) => new URL(page.url()).searchParams.get(name)

/** What the tiles and the switch count: the same, searched or not. */
const countsOf = (page) =>
  page.evaluate(() =>
    [
      ...[...document.querySelectorAll('[data-slot="tile-row"] [data-slot="tile"]')].map(
        (tile) => tile.textContent ?? '',
      ),
      document.querySelector('[role="radiogroup"]')?.textContent ?? '',
    ].join(' | '),
  )

/** Each tab's "N found", in order, while a search is on. */
const foundOnTabs = (page) =>
  page
    .locator('[data-actions-tabs] [role="tab"] [data-slot="tab-found"]')
    .evaluateAll((all) => all.map((one) => (one.textContent ?? '').trim()))

/** Types a search and waits for the server's answer to show. */
async function searchFor(page, words) {
  await searchBox(page).fill(words)
  await page.waitForFunction(
    (wanted) => new URL(window.location.href).searchParams.get('q') === wanted,
    words,
  )
  await page
    .locator('[data-actions-tabs] [role="tab"] [data-slot="tab-found"]')
    .first()
    .waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
}

/**
 * A project's panel, measured in its own box: where it sits, its tabs on one row, anything past
 * its edge or cut, and (on touch) each control under 44px each way, by what a finger can hit.
 */
function measurePanel(page, taps) {
  return page.getByRole('dialog').evaluate(
    (box, { taps, tap }) => {
      const view = { width: document.documentElement.clientWidth, height: window.innerHeight }
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      const px = (value) => Number.parseFloat(value) || 0
      const room = (element) => {
        const rect = element.getBoundingClientRect()
        const after = getComputedStyle(element, '::after')
        if (after.content === 'none' || after.position !== 'absolute') return rect
        return {
          width: Math.max(rect.width, rect.width - px(after.left) - px(after.right)),
          height: Math.max(rect.height, rect.height - px(after.top) - px(after.bottom)),
        }
      }
      const edge = box.getBoundingClientRect()
      const cut = []
      const small = []
      for (const element of box.querySelectorAll('*')) {
        if (element.closest('.sr-only')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width <= 1 || rect.height <= 1) continue
        const clips = ['hidden', 'clip'].includes(getComputedStyle(element).overflowX)
        if (rect.right > edge.right + 1 || rect.left < edge.left - 1)
          cut.push(`${named(element)} runs past its edge`)
        else if (clips && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        if (taps && element.matches('button, [role=tab], a[data-slot=button]')) {
          const { width: wide, height: tall } = room(element)
          if (wide < tap - 0.5 || tall < tap - 0.5)
            small.push(
              `${named(element)} is ${String(Math.round(wide))}x${String(Math.round(tall))}`,
            )
        }
      }
      const tabs = [...box.querySelectorAll('[data-slot="panel-tabs"] [role="tab"]')]
      const tops = tabs.map((tab) => tab.getBoundingClientRect().top)
      const row = box.querySelector('[data-slot="panel-tabs"]')
      return {
        sheet:
          box.matches('[data-slot="bottom-sheet"]') ||
          box.closest('[data-slot="bottom-sheet"]') !== null,
        inside:
          edge.top >= -0.5 &&
          edge.left >= -0.5 &&
          edge.right <= view.width + 0.5 &&
          edge.bottom <= view.height + 0.5,
        tabs: tabs.map((tab) => (tab.getAttribute('aria-label') ?? tab.textContent ?? '').trim()),
        oneRow:
          tops.every((top) => Math.abs(top - (tops[0] ?? 0)) <= 1.5) &&
          Boolean(row && row.scrollWidth <= row.clientWidth + 1),
        steps: box.querySelectorAll('[data-slot="panel-steps"]').length,
        sideways: document.documentElement.scrollWidth > window.innerWidth,
        cut,
        small,
      }
    },
    { taps, tap: TAP },
  )
}

/** The search, then a project's name, at one size and theme. */
async function checkSearch(browser, size, theme) {
  const at = `search ${String(size.width)}x${String(size.height)} ${theme}`
  const touch = size.width < 1024
  const phone = size.width < 640
  const name = `actions-search-${String(size.width)}-${theme}`
  const page = await newPage(browser, size, theme)
  const { sent, searches, panels } = serve(page)
  await open(page, '?view=everyone')
  const before = await rowsShown(page)
  const counts = await countsOf(page)
  check(
    (await searchLine(page).count()) === 0 && (await foundOnTabs(page)).length === 0,
    `${at}: with no search, nothing says what is hidden`,
  )
  const place = await page.evaluate(() => {
    const box = document.querySelector('[data-slot="actions-search"]')?.getBoundingClientRect()
    const tabs = document
      .querySelector('[data-actions-tabs] [role="tablist"]')
      ?.getBoundingClientRect()
    const tiles = document.querySelector('[data-slot="tile-row"]')?.getBoundingClientRect()
    return box && tabs && tiles
      ? { over: box.bottom <= tabs.top + 1, under: box.top >= tiles.bottom - 1 }
      : null
  })
  check(
    place !== null && place.over && place.under,
    `${at}: the search box is under the tiles and over the tabs`,
  )

  // A search: one read for the whole word, the line, and each tab's "found".
  const reads = searches.length
  await searchFor(page, 'northwind')
  const asked = searches.slice(reads)
  check(
    asked.length > 0 && asked.every((q) => q === 'northwind'),
    `${at}: the server is asked for the whole word only (${asked.join(', ')})`,
  )
  const found = await rowsShown(page)
  const line = ((await searchLine(page).locator('[role="status"]').textContent()) ?? '').trim()
  check(
    found > 0 &&
      found < before &&
      line === `Showing ${String(found)} of ${String(before)} actions.` &&
      (await searchLine(page).getByRole('button', { name: 'Show all' }).count()) === 1,
    `${at}: the page says what it hides, with "Show all" (${line})`,
  )
  const tabsFound = await foundOnTabs(page)
  check(
    tabsFound.length === 3 &&
      tabsFound.every((words) => /^\d+ found$/.test(words)) &&
      tabsFound[0] === `${String(found)} found`,
    `${at}: each tab says how many it found (${tabsFound.join(', ')})`,
  )
  check(
    (await countsOf(page)) === counts,
    `${at}: the tiles and the switch count every action, searched or not`,
  )
  check(
    paramOf(page, 'q') === 'northwind' && paramOf(page, 'view') === 'everyone',
    `${at}: the search is in the address, with the view kept (${page.url()})`,
  )
  report(await measure(page, touch), `${at}, searched`, touch)

  // No match: the page says so, with its own Show all.
  await searchFor(page, 'zzzz')
  check(
    (await page.getByRole('heading', { name: 'No action matches your search.' }).count()) === 1 &&
      (await rowsShown(page)) === 0,
    `${at}: a search with no match says so`,
  )
  report(await measure(page, touch), `${at}, no match`, touch)

  // Show all: the search goes, and the focus lands in the box.
  await searchFor(page, 'northwind')
  await searchLine(page).getByRole('button', { name: 'Show all' }).click()
  await searchLine(page).waitFor({ state: 'detached', timeout: 10_000 })
  await page.waitForTimeout(400)
  check(
    (await searchBox(page).inputValue()) === '' &&
      (await rowsShown(page)) === before &&
      paramOf(page, 'q') === null &&
      (await page.evaluate(() => document.activeElement?.getAttribute('type') === 'search')),
    `${at}: Show all clears the search, and the focus is in the box (${page.url()})`,
  )

  // A project's name: a button that opens the panel in place.
  const first = page.locator('[role="tabpanel"]:not([hidden]) [data-project-name]').first()
  const projectId = await first.getAttribute('data-project-name')
  const projectName = ((await first.textContent()) ?? '').trim()
  check(
    (await first.evaluate((one) => one.tagName)) === 'BUTTON' &&
      (await first.getAttribute('aria-haspopup')) === 'dialog' &&
      panels.length === 0,
    `${at}: a project's name is a button, and nothing of the panel is read before it is pressed (${projectName})`,
  )
  await first.click()
  const dialog = page.getByRole('dialog', { name: projectName })
  await dialog.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 20_000 })
  await settle(page)
  await page.waitForTimeout(400)
  const panel = await measurePanel(page, touch)
  check(
    paramOf(page, 'project') === projectId && panels.includes(projectId ?? ''),
    `${at}: the name opens ${projectName}'s panel in place, with the project in the address`,
  )
  check(
    JSON.stringify(panel.tabs) ===
      JSON.stringify(['Status', 'Actions 3', 'Meetings 2', 'Win plan']) && panel.oneRow,
    `${at}: the panel's four tabs are on one row (${panel.tabs.join(', ')})`,
  )
  check(panel.steps === 0, `${at}: no Previous and Next here: this page has no list to follow`)
  check(
    panel.inside && (phone ? panel.sheet : !panel.sheet),
    `${at}: the panel fits the screen, as ${phone ? 'a sheet' : 'a panel at the side'}`,
  )
  check(!panel.sideways, `${at}, the panel: nothing scrolls sideways`)
  check(
    panel.cut.length === 0,
    `${at}, the panel: nothing is cut off ${panel.cut.slice(0, 3).join('; ')}`,
  )
  if (touch) {
    check(
      panel.small.length === 0,
      `${at}, the panel: every button and tab is ${String(TAP)}px or more each way ${panel.small.slice(0, 4).join('; ')}`,
    )
  }
  await popShot(page, `${name}-panel`)

  // It closes by Esc (on a phone, by Back), and the name has the focus again.
  if (phone) await page.goBack()
  else await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached', timeout: 10_000 })
  await page.waitForTimeout(400)
  const back = await page.evaluate(
    () => document.activeElement?.getAttribute('data-project-name') ?? null,
  )
  check(
    paramOf(page, 'project') === null && paramOf(page, 'view') === 'everyone',
    `${at}: ${phone ? 'Back' : 'Esc'} closes the panel, and the page is as it was (${page.url()})`,
  )
  check(back === projectId, `${at}: the focus is back on the name (${String(back)})`)
  check(sent.length === 0, `${at}: nothing is sent (${sent.join(' | ')})`)

  // The shot (see `shot`): the page with a search on.
  await searchFor(page, 'northwind')
  await shot(page, name)

  // A reload keeps the search: the box and the read both have it. It comes last: under this
  // check's fixed clock, a reload leaves the page's own clock seconds ahead of its timeline, so a
  // row that fades after it would start late (in this check only, not in a real browser).
  await page.reload()
  await page.locator('[data-slot="action-list"]').first().waitFor({ timeout: 60_000 })
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 60_000 })
  await searchLine(page).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  check(
    (await searchBox(page).inputValue()) === 'northwind' &&
      (await rowsShown(page)) === found &&
      paramOf(page, 'q') === 'northwind',
    `${at}: a reload keeps the search, in the address, the box and the list`,
  )
  await page.close()
}

/** The search and a project's name, by keyboard alone. */
async function checkSearchKeys(browser, size) {
  const at = `search keys ${String(size.width)}`
  const page = await newPage(browser, size, 'light')
  const { sent } = serve(page)
  await open(page, '?view=everyone')
  const before = await rowsShown(page)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const onBox = await tabUntil(
    page,
    () => document.activeElement?.getAttribute('type') === 'search',
  )
  check(onBox, `${at}: Tab reaches the search box`)
  await page.keyboard.type('northwind')
  await searchLine(page).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  const found = await rowsShown(page)
  check(
    found > 0 && found < before && paramOf(page, 'q') === 'northwind',
    `${at}: the keys search, and the focus stays in the box (${String(found)} of ${String(before)})`,
  )
  check(
    await page.evaluate(() => document.activeElement?.getAttribute('type') === 'search'),
    `${at}: the box keeps the focus while the list changes`,
  )

  // Tab on to a project's name; Enter opens its panel, Esc gives the focus back.
  const onName = await tabUntil(page, () => document.activeElement?.matches('[data-project-name]'))
  const named = await page.evaluate(() => ({
    id: document.activeElement?.getAttribute('data-project-name') ?? null,
    words: (document.activeElement?.textContent ?? '').trim(),
  }))
  check(onName && named.id !== null, `${at}: Tab reaches a project's name (${named.words})`)
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: named.words })
  await dialog.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 20_000 })
  await settle(page)
  check(
    paramOf(page, 'project') === named.id && paramOf(page, 'q') === 'northwind',
    `${at}: Enter opens its panel, with the search kept (${page.url()})`,
  )
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached', timeout: 10_000 })
  await page.waitForTimeout(400)
  const back = await page.evaluate(
    () => document.activeElement?.getAttribute('data-project-name') ?? null,
  )
  check(
    back === named.id && paramOf(page, 'project') === null && paramOf(page, 'q') === 'northwind',
    `${at}: Esc closes it, and the focus is back on the name (${String(back)})`,
  )

  // Back to "Show all": Enter clears the search, and the focus lands in the box.
  const onShowAll = await tabUntil(
    page,
    () => document.activeElement?.textContent?.trim() === 'Show all',
    40,
    true,
  )
  check(onShowAll, `${at}: Shift+Tab reaches "Show all"`)
  await page.keyboard.press('Enter')
  await searchLine(page).waitFor({ state: 'detached', timeout: 10_000 })
  await page.waitForTimeout(400)
  check(
    (await searchBox(page).inputValue()) === '' &&
      (await rowsShown(page)) === before &&
      paramOf(page, 'q') === null &&
      (await page.evaluate(() => document.activeElement?.getAttribute('type') === 'search')),
    `${at}: Enter on "Show all" clears the search, and the focus is in the box`,
  )
  check(sent.length === 0, `${at}: nothing is sent (${sent.join(' | ')})`)
  await page.close()
}

const browser = await chromium.launch()
try {
  for (const theme of THEMES) {
    for (const size of LAYOUT_SIZES) {
      await checkLayout(browser, size, theme)
    }
  }
  for (const size of KEYBOARD_SIZES) {
    await checkKeyboard(browser, size)
  }
  for (const theme of THEMES) {
    for (const size of HEAD_SIZES) {
      await checkHeadStartLayout(browser, size, theme)
    }
  }
  for (const size of KEYBOARD_SIZES) {
    await checkHeadStartKeys(browser, size)
  }
  for (const theme of THEMES) {
    for (const size of SEARCH_SIZES) {
      await checkSearch(browser, size, theme)
    }
  }
  for (const size of KEYBOARD_SIZES) {
    await checkSearchKeys(browser, size)
  }
} finally {
  await browser.close()
  await server.close()
  await source.close()
}

if (unanswered.size > 0) {
  console.log(
    `\nnote  calls this check left unanswered (a 404): ${[...unanswered].sort().join(', ')}`,
  )
}
if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
