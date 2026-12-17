/**
 * PLAN-V38 T5-3's browser check: the Strategy meeting's Actions page (choice 29, "Screen sizes").
 *
 *   node scripts/strategy-actions.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/strategy-actions.js   # and a screenshot of each size and theme
 *
 * It starts the website with Vite on a free port and opens /strategy-meeting/actions in Chromium:
 * the real page, in the app's own frame. There is no backend: every API call is answered here,
 * from the tests' made-up actions (`src/apps/strategy-meeting/actions/fixtures.ts`), which change
 * as a tick, an Undo or a bulk button changes them, and the dev server's own `/api` proxy points
 * at a closed port while it runs. On the tests' day (Thursday 17 December 2026, Melbourne time), at
 * 390, 768, 1024, 1280 and 1440px wide, in light and dark, it checks:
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
 *    ticks it done.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Made-up names
 * only, and nothing is sent anywhere: an API call it doesn't know gets a 404 here, and is listed.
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
const KEYBOARD_SIZES = [SIZES[0], SIZES[4]]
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

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5306, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5306/'
const fx = await server.ssrLoadModule('/src/apps/strategy-meeting/actions/fixtures.ts')
const words = await server.ssrLoadModule('/src/apps/strategy-meeting/actions/words.ts')

/** Sam Sample, signed in with the Strategy meeting's tick, and the Run tick when asked. */
function signedIn(run) {
  return {
    auth_required: true,
    user: {
      id: fx.SAM.id,
      email: 'sam@example.test',
      username: 'sam',
      name: fx.SAM.name,
      position: null,
      role: 'staff',
      hubspot: 'linked',
      apps: ['strategy_meeting'],
      features: run ? ['strategy_meeting.join', 'strategy_meeting.run'] : ['strategy_meeting.join'],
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
 * lists, the task check, each change and several at once. Each change is kept in `sent`.
 */
function serve(page, { run = false } = {}) {
  const state = fx.actionsState({ canRun: run })
  const sent = []
  const me = signedIn(run)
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
      return json(fx.pageOf(state, view, tab === 'later' || tab === 'done' ? tab : 'now'))
    }
    if (path === `${ACTIONS}/check` && request.method() === 'POST') return json(fx.checked())
    if (path === `${ACTIONS}/bulk` && request.method() === 'POST') {
      const body = request.postDataJSON()
      sent.push(`POST /bulk ${String(body.change)} ${String(body.ids.length)}`)
      return json(fx.changeManyOn(state, body.change, body.ids))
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
  return { state, sent }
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
  // Done before the minutes went: the line says what the send does, not the server's old words.
  const doneLine = (
    (await page
      .locator('[data-action-row]', { hasText: fx.DONE_BEFORE_MINUTES })
      .locator('[data-slot="task-not-made"]')
      .textContent()) ?? ''
  ).trim()
  check(
    doneLine === words.DONE_TASK_LATER,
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

const browser = await chromium.launch()
try {
  // The first visit makes Vite gather the page's packages, and it may reload the page once.
  {
    const page = await newPage(browser, SIZES[4], 'light')
    serve(page)
    await open(page, '', 120_000)
    await page.waitForTimeout(1_500)
    await page.close()
  }
  for (const theme of THEMES) {
    for (const size of SIZES) {
      await checkLayout(browser, size, theme)
    }
  }
  for (const size of KEYBOARD_SIZES) {
    await checkKeyboard(browser, size)
  }
} finally {
  await browser.close()
  await server.close()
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
