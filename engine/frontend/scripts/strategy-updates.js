/**
 * PLAN-V38 T3-3's browser check: Status updates, in the real app, at every screen size.
 *
 *   node scripts/strategy-updates.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/strategy-updates.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' made-up data, `src/apps/strategy-meeting/updates/fixtures.ts`), on the day
 * before the meeting (Monday 21 December 2026, 4:00 pm in Melbourne), opens
 * /strategy-meeting/updates in Chromium, and checks, in light and in dark:
 *
 * 1. at 1440 by 900 and 1280 by 800: the three tiles in one row, the two drafts side by side, the
 *    save bar held under the top bar as the page scrolls under it, Edit as a 768px pop-up, and
 *    the team tab with a person's projects open;
 * 2. at 768 by 1024 (a tablet): the same, with the drafts in one column, and the first tile the
 *    whole width over the other two;
 * 3. at 390 by 844 (a phone): one draft at a time, the save bar pinned at the bottom, Edit from
 *    the bottom, and every control at least 44px each way; in light, the whole flow too: Undo in
 *    the 5 seconds sends nothing, then each draft's own "Save to HubSpot" ("Draft 2 of 2" next),
 *    to "You're ready for tomorrow." and "Back to Today";
 * 4. at each size, nothing scrolls the page sideways and nothing is cut off;
 * 5. at 1440 and 390, by keyboard alone: Enter on each of a card's quick changes, "Don't fill",
 *    "Fill it", "Keep the old one" and "Use the draft". While the change is on its way (each one
 *    takes 0.8 seconds here), the focus stays on its button in the card, marked as off, and a
 *    second Enter sends nothing more. Then the same button says the other word, with the focus
 *    still on it. On a phone, "Keep the old one" confirms at once: Undo takes the focus, and Esc
 *    saves nothing (PLAN-V38 T3-5);
 * 6. at 1440, by keyboard alone: Tab to Edit, a change, Space on "No next action" turning the
 *    next action's three boxes off and on again, Tab to "Save changes", the focus back on Edit;
 *    then the save bar's button, Esc to undo, the save, and "Saved to HubSpot at 4:12 pm" with the
 *    focus on "See key projects";
 * 7. at each size, in light and dark: each draft card's section colour mark, a 4 by 16px bar
 *    beside its section's title, at least 3:1 against the card, and the one on the team's rows
 *    (PLAN-V38 choice 33);
 * 8. at each size, in light and dark, as the page opens: "Your updates" has its whole 2px
 *    underline, not cut off by the tab row (the design fixes after the review of 17 Dec).
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: an API call it doesn't know gets a 404 here, the dev server's own `/api` proxy points
 * at a closed port while it runs, and any other address is refused. Made-up names only.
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
const PHONE = { width: 390, height: 844 }
const TABLET = { width: 768, height: 1024 }
const SMALL_LAPTOP = { width: 1280, height: 800 }
const LAPTOP = { width: 1440, height: 900 }
const SIZES = [PHONE, TABLET, SMALL_LAPTOP, LAPTOP]
const THEMES = ['light', 'dark']
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
/** The app's top bar: the save bar is held under it. */
const TOP_BAR = 56
/** Edit's pop-up on a laptop and a tablet (PLAN-V38 "Screen sizes"), 16px in from each side. */
const EDIT_WIDTH = 768
/** The 5-second hold, and a little more. */
const HOLD = 5600
/** Undo takes no press for its first 400ms (`HoldUndo`). */
const UNDO_GUARD = 500
/**
 * A change to a card comes back this long after it is sent, as on a slow connection: long enough
 * for Chrome to drop the focus of a button that is `disabled` while it waits.
 */
const CHANGE_WAIT = 800
/** How soon after a press the focus is looked at, while its change is still on its way. */
const WHILE_IT_WAITS = 200
/** The day before the meeting, 4:00 pm in Melbourne. */
const TODAY = new Date('2026-12-21T05:00:00Z')
const PAGE_LINE = 'Your key projects, ready for the strategy meeting tomorrow'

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
  server: { host: '127.0.0.1', port: 5338, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5338/'
const fx = await server.ssrLoadModule('/src/apps/strategy-meeting/updates/fixtures.ts')

const ME = {
  auth_required: true,
  user: {
    id: fx.SAM.id,
    email: 'sam@example.test',
    username: 'sam',
    name: fx.SAM.name,
    position: null,
    role: 'staff',
    apps: ['strategy_meeting'],
    features: ['strategy_meeting.join'],
    hubspot: 'linked',
  },
  session: null,
  platform_admin_name: 'Al Sample',
  first_sign_in: false,
}

const LONGER =
  ' Their facilities manager wants the furniture schedule and the revised floor plan before the board pack closes on 29 January.'

/** The tests' page, with a long company name and a long draft, so wrapping is checked too. */
function startingPage() {
  const page = fx.updatesPage()
  return {
    ...page,
    items: page.items.map((item) =>
      item.project_id === fx.NORTHWIND
        ? {
            ...item,
            company_name: 'Northwind Traders Australia Holdings',
            draft: { ...item.draft, text: `${item.draft.text}${LONGER}` },
            will_save: `${item.will_save}${LONGER}`,
          }
        : item,
    ),
  }
}

/** A card that still waits for its person, as the page has it (`use-save.ts`). */
const waits = (card) => !card.ready || card.state === 'not_saved' || card.state === 'saving'

/**
 * A made-up server for one page: the reads, a change to a card, the check, the save and Remind.
 * `saves` counts what reached the save, so Undo can be shown to send nothing, and `changes` the
 * changes to a card, so a second Enter can be shown to send nothing more.
 */
function serverFor() {
  const state = { page: startingPage(), team: fx.teamPage(), saves: 0, changes: 0 }
  const byIds = (body) =>
    body.items
      .map((pick) => state.page.items.find((item) => item.project_id === pick.project_id))
      .filter(Boolean)
  async function answer(route) {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    const body = method === 'GET' ? null : request.postDataJSON()
    if (path === '/auth/me') return json(ME)
    if (path === '/strategy-meeting/updates') return json(state.page)
    if (path === '/strategy-meeting/updates/team') return json(state.team)
    if (path === '/strategy-meeting/updates/count') {
      return json(fx.updatesCount(state.page.items.filter(waits).length))
    }
    if (path === '/strategy-meeting/updates/preview') return json(fx.previewOf(byIds(body)))
    if (path === '/strategy-meeting/updates/save') {
      state.saves += 1
      const cards = byIds(body)
      state.page = fx.pageAfter(
        state.page,
        cards.map((card) => card.project_id),
      )
      return json(fx.savedOf(cards))
    }
    if (path === '/strategy-meeting/updates/remind') {
      state.team = {
        ...state.team,
        rows: state.team.rows.map((row) =>
          row.person.id === body.person_id
            ? { ...row, reminded_today: true, can_remind: false }
            : row,
        ),
      }
      return json({ person: fx.JO, reminded_on: fx.DAY_BEFORE })
    }
    const one = /^\/strategy-meeting\/updates\/([^/]+)$/.exec(path)
    if (one && method === 'PATCH') {
      state.changes += 1
      await new Promise((done) => {
        setTimeout(done, CHANGE_WAIT)
      })
      const card = state.page.items.find((item) => item.project_id === one[1])
      if (card) {
        const after = fx.applyEdit(card, body)
        state.page = {
          ...state.page,
          items: state.page.items.map((item) =>
            item.project_id === after.project_id ? after : item,
          ),
        }
        return json(after)
      }
    }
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
  return { state, answer }
}

async function newPage(browser, size, theme) {
  const phone = size.width < 640
  const page = await browser.newPage({
    viewport: size,
    colorScheme: theme,
    isMobile: phone,
    hasTouch: phone,
  })
  if (theme === 'dark') {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  // Nothing leaves this computer: only the dev server answers, and the API calls are answered here.
  const here = new URL(base).origin
  await page.route(
    (url) => url.origin !== here,
    (route) => route.abort(),
  )
  const made = serverFor()
  await page.route('**/api/v1/**', made.answer)
  return { page, server: made.state }
}

async function open(page) {
  await page.clock.setFixedTime(TODAY)
  await page.goto(`${base}strategy-meeting/updates`)
  await page.getByText(PAGE_LINE).first().waitFor({ timeout: 60_000 })
  await page.locator('[data-slot=draft-card]').first().waitFor({ timeout: 30_000 })
  // The splash lifts once the page is there, and is gone in about 2.4 seconds.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
  await page.evaluate(() => document.fonts.ready)
  // Fades in.
  await page.waitForTimeout(500)
}

/**
 * Sideways scroll, anything past the screen's edge, and anything cut off or scrolling sideways
 * inside its own box, inside `root`. What a box of its own clips (a progress bar's fill, slid to
 * the left) counts only as far as that box shows it. On a phone (`taps`), every control under
 * 44px each way too.
 */
function measure(page, root, taps) {
  return page.evaluate(
    ({ root, taps, tap }) => {
      const box = document.querySelector(root)
      const width = document.documentElement.clientWidth
      const overflow = (element) => getComputedStyle(element).overflowX
      const cut = []
      const small = []
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      for (const element of box ? box.querySelectorAll('*') : []) {
        // Words only for screen readers (`sr-only`) are 1px on purpose.
        if (element.closest('.sr-only, [inert]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width <= 1 || rect.height <= 1) continue
        let { left, right } = rect
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          if (overflow(parent) === 'visible') continue
          const shown = parent.getBoundingClientRect()
          left = Math.max(left, shown.left)
          right = Math.min(right, shown.right)
        }
        const own = overflow(element)
        if (right > width + 1 || left < -1) cut.push(`${named(element)} runs past the edge`)
        else if (own !== 'visible' && element.scrollWidth > element.clientWidth + 1) {
          const scrolls = own === 'auto' || own === 'scroll'
          cut.push(`${named(element)} ${scrolls ? 'scrolls sideways' : 'is cut off'}`)
        }
        // A tap can't reach a part with no pointer events, like the hidden copy of a tick box a
        // form keeps for itself.
        const control =
          element.matches(
            'button, input, select, textarea, [role=tab], [role=combobox], a[data-slot=button]',
          ) && getComputedStyle(element).pointerEvents !== 'none'
        // A tick box is small to look at, with a 44px place to tap around it (its ::after).
        const tick = element.matches('[role=checkbox]')
          ? getComputedStyle(element, '::after')
          : null
        const tall = (tick && parseFloat(tick.height)) || rect.height
        const wide = (tick && parseFloat(tick.width)) || rect.width
        if (taps && control && (tall < tap - 0.5 || wide < tap - 0.5)) {
          small.push(`${named(element)} is ${Math.round(wide)}x${Math.round(tall)}`)
        }
      }
      return {
        found: Boolean(box),
        sideways: document.documentElement.scrollWidth > window.innerWidth,
        cut,
        small,
      }
    },
    { root, taps, tap: TAP },
  )
}

function report(at, fit, taps) {
  check(fit.found, `${at}: the part is there`)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every control is at least ${TAP.toString()}px each way ${fit.small.slice(0, 4).join('; ')}`,
    )
  }
}

/** All of the page, or only the window while a pop-up or a sheet is open. From the top. */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  if (!whole) {
    await page.screenshot({ path: join(SHOTS, `${name}.png`) })
    return
  }
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(100)
  // A whole-page picture lays the page out again while it is taken, and the tab's underline (it
  // slides, with `layoutId`) was caught mid-slide, away from its tab, as if it were missing. With
  // reduced motion it stays in place, as it does on the screen once the page has opened.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(50)
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
  await page.emulateMedia({ reducedMotion: null })
}

/**
 * The selected tab's underline, and how much of it shows: a tab row that scrolls cuts off what
 * sticks out of its box, the underline too.
 */
function underline(page) {
  return page.evaluate(() => {
    const list = document.querySelector('[data-slot=tabs-list]')
    const line = list?.querySelector('[role=tab][aria-selected=true] [data-slot=tab-indicator]')
    if (!list || !line) return null
    const own = line.getBoundingClientRect()
    if (getComputedStyle(list).overflowY === 'visible')
      return { height: own.height, shown: own.height }
    const top = list.getBoundingClientRect().top + list.clientTop
    const bottom = top + list.clientHeight
    return {
      height: own.height,
      shown: Math.max(0, Math.min(own.bottom, bottom) - Math.max(own.top, top)),
    }
  })
}

function checkUnderline(at, line) {
  check(
    line !== null && line.height >= 1.9 && line.shown >= line.height - 0.05,
    `${at}: "Your updates" has its whole 2px underline as the page opens (${JSON.stringify(line)})`,
  )
}

/**
 * Each section colour mark inside these parts (a draft card, or a person's row on the team): its
 * tone, its size, and its contrast with what is behind it. A colour is read through a canvas, so
 * any way the browser writes it counts, and the see-through layers behind the mark (like the
 * team's tinted list over its card) are painted on in order, as the screen shows them.
 */
function sectionMarks(page, parts) {
  return page.evaluate((parts) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const paint = canvas.getContext('2d', { willReadFrequently: true })
    const pixel = () => [...paint.getImageData(0, 0, 1, 1).data]
    const layer = (color) => {
      paint.fillStyle = color
      paint.fillRect(0, 0, 1, 1)
    }
    // The layers behind an element, from its own up to the first that hides what is under it.
    const behind = (element) => {
      const layers = []
      for (let at = element; at; at = at.parentElement) {
        const color = getComputedStyle(at).backgroundColor
        layers.push(color)
        paint.clearRect(0, 0, 1, 1)
        layer(color)
        if (pixel()[3] === 255) break
      }
      paint.clearRect(0, 0, 1, 1)
      for (const color of layers.reverse()) layer(color)
      return pixel().slice(0, 3)
    }
    const own = (element) => {
      paint.clearRect(0, 0, 1, 1)
      layer(getComputedStyle(element).backgroundColor)
      return pixel().slice(0, 3)
    }
    const light = (rgb) =>
      rgb
        .map((value) => {
          const part = value / 255
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
        })
        .reduce((sum, part, at) => sum + part * [0.2126, 0.7152, 0.0722][at], 0)
    return [...document.querySelectorAll(parts)].map((part) => {
      const mark = part.querySelector('[data-slot=section-mark]')
      if (!mark?.parentElement) return null
      const box = mark.getBoundingClientRect()
      const a = light(own(mark))
      const b = light(behind(mark.parentElement))
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      return {
        tone: mark.getAttribute('data-tone'),
        title: mark.parentElement.textContent?.trim() ?? '',
        size: `${String(Math.round(box.width))}x${String(Math.round(box.height))}`,
        ratio: Math.round(ratio * 100) / 100,
      }
    })
  }, parts)
}

function checkMarks(at, marks, tones) {
  check(
    marks.length === tones.length && marks.every((mark, index) => mark?.tone === tones[index]),
    `${at}: each one has its section's colour mark (${JSON.stringify(marks.map((mark) => mark?.tone))})`,
  )
  for (const mark of marks) {
    if (!mark) continue
    check(
      mark.size === '4x16' && mark.ratio >= 3 && mark.title.length > 0,
      `${at}: the ${String(mark.tone)} mark is a 4 by 16px bar beside "${mark.title.slice(0, 40)}", ${String(mark.ratio)}:1 against it`,
    )
  }
}

/** Where each draft card is, and each tile. */
function layout(page) {
  return page.evaluate(() => {
    const place = (element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width }
    }
    const row = document.querySelector('[data-slot=tile-row]')
    return {
      cards: [...document.querySelectorAll('[data-slot=draft-card]')].map(place),
      row: row ? place(row) : null,
      tiles: row ? [...row.children].map(place) : [],
    }
  })
}

/** The save bar's place in the window, how far the page has scrolled, and where the tiles are. */
function barPlace(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-slot=save-bar]')
    const tiles = document.querySelector('[data-slot=tile-row]')
    if (!bar) return null
    const rect = bar.getBoundingClientRect()
    return {
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      height: window.innerHeight,
      scrolled: Math.round(window.scrollY),
      tilesTop: tiles ? Math.round(tiles.getBoundingClientRect().top) : null,
    }
  })
}

async function checkLaptop(browser, size, theme) {
  const at = `${String(size.width)} ${theme}`
  const { page } = await newPage(browser, size, theme)
  await open(page)
  checkUnderline(at, await underline(page))
  const tablet = size.width < 1024
  const placed = await layout(page)
  const [first, second] = placed.cards
  check(
    placed.cards.length === 2,
    `${at}: the two drafts to check (${String(placed.cards.length)})`,
  )
  if (first && second) {
    check(
      tablet
        ? second.y > first.y && near(second.x, first.x)
        : near(second.y, first.y) && second.x > first.x + first.width,
      `${at}: the drafts ${tablet ? 'in one column' : 'side by side'}`,
    )
  }
  const tiles = placed.tiles
  if (tablet) {
    check(
      tiles.length === 3 &&
        placed.row !== null &&
        near(tiles[0].width, placed.row.width) &&
        near(tiles[1].y, tiles[2].y) &&
        tiles[1].y > tiles[0].y,
      `${at}: the meeting's tile the whole width, the other two side by side under it`,
    )
  } else {
    check(
      tiles.length === 3 && tiles.every((tile) => near(tile.y, tiles[0].y)),
      `${at}: the three tiles in one row`,
    )
  }
  report(`${at}, your updates`, await measure(page, '#page', false), false)
  checkMarks(`${at}, the drafts`, await sectionMarks(page, '[data-slot=draft-card]'), [
    'now',
    'next',
  ])
  await shot(page, `updates-${String(size.width)}-${theme}`)

  // The save bar stays under the top bar while the page scrolls under it.
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
  })
  await page.waitForTimeout(300)
  const bar = await barPlace(page)
  check(
    bar !== null &&
      bar.scrolled > 0 &&
      near(bar.top, TOP_BAR) &&
      bar.tilesTop !== null &&
      bar.tilesTop < bar.bottom,
    `${at}: the save bar is held under the top bar as the page scrolls under it (${JSON.stringify(bar)})`,
  )
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })

  // Edit: a 768px pop-up in the middle.
  await page.getByRole('button', { name: 'Edit' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Edit the update' })
  await dialog.waitFor()
  await page.waitForTimeout(400)
  const box = await dialog.boundingBox()
  const wide = Math.min(EDIT_WIDTH, size.width - 32)
  check(
    box !== null && near(box.width, wide) && near(box.x + box.width / 2, size.width / 2),
    `${at}: Edit is a ${String(wide)}px pop-up in the middle (${box ? String(Math.round(box.width)) : 'none'})`,
  )
  report(`${at}, Edit`, await measure(page, '[role=dialog]', false), false)
  await shot(page, `updates-${String(size.width)}-${theme}-edit`, false)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  // The team, with Jo's projects open.
  await page.getByRole('tab', { name: /^The team/ }).click()
  await page.getByText('Pat Sample').waitFor()
  await page.getByRole('button', { name: "Show Jo's projects" }).click()
  await page.getByText('Wide World Importers').waitFor()
  report(`${at}, the team`, await measure(page, '#page', false), false)
  checkMarks(`${at}, Jo's projects`, await sectionMarks(page, `[data-person="${fx.JO.id}"]`), [
    'focus',
  ])
  await shot(page, `updates-${String(size.width)}-${theme}-team`)
  await page.close()
}

async function checkPhone(browser, theme) {
  const at = `390 ${theme}`
  const { page, server: made } = await newPage(browser, PHONE, theme)
  await open(page)
  checkUnderline(at, await underline(page))
  check((await page.locator('[data-slot=draft-card]').count()) === 1, `${at}: one draft at a time`)
  check(await page.getByText('Draft 1 of 2').isVisible(), `${at}: "Draft 1 of 2"`)
  const bar = await barPlace(page)
  check(
    bar !== null && near(bar.bottom, bar.height),
    `${at}: the save bar is pinned at the bottom (${JSON.stringify(bar)})`,
  )
  report(`${at}, the first draft`, await measure(page, '#page', true), true)
  checkMarks(`${at}, the draft`, await sectionMarks(page, '[data-slot=draft-card]'), ['now'])
  report(`${at}, the save bar`, await measure(page, '[data-slot=save-bar]', true), true)
  // The card ends with its next action right over its buttons, with no blank room between.
  const room = await page.evaluate(() => {
    const footer = document.querySelector('[data-slot=draft-card] footer')
    const line = footer?.querySelector('p')
    const button = footer?.querySelector('button')
    if (!line || !button) return null
    return Math.round(button.getBoundingClientRect().top - line.getBoundingClientRect().bottom)
  })
  check(
    room !== null && room <= 24,
    `${at}: the next action sits right over its buttons (${String(room)}px between)`,
  )
  // The page ends above the bar: the last tile's bottom is still in view over it.
  const end = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
    const tiles = [...document.querySelectorAll('[data-slot=tile-row] > *')]
    const last = tiles.at(-1)?.getBoundingClientRect().bottom ?? 0
    const top = document.querySelector('[data-slot=save-bar]')?.getBoundingClientRect().top ?? 0
    return { last: Math.round(last), bar: Math.round(top) }
  })
  check(end.last <= end.bar, `${at}: the page ends above the bar (${JSON.stringify(end)})`)
  await shot(page, `updates-390-${theme}`)

  // Edit comes up from the bottom.
  await page.getByRole('button', { name: 'Edit' }).click()
  const sheet = page.locator('[data-slot=bottom-sheet]')
  await sheet.waitFor()
  await page.waitForTimeout(500)
  const sheetBox = await sheet.boundingBox()
  check(
    sheetBox !== null && near(sheetBox.y + sheetBox.height, PHONE.height) && near(sheetBox.x, 0),
    `${at}: Edit comes up from the bottom`,
  )
  report(`${at}, Edit`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, `updates-390-${theme}-edit`, false)
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'hidden' })

  if (theme === 'light') {
    const save = page
      .getByRole('region', { name: 'Save your updates' })
      .getByRole('button', { name: 'Save to HubSpot' })
    // Undo, in the 5 seconds: nothing is sent.
    await save.tap()
    const undo = page.getByRole('button', { name: 'Undo' })
    await undo.waitFor()
    await shot(page, 'updates-390-hold', false)
    await page.waitForTimeout(UNDO_GUARD)
    await undo.tap()
    await save.waitFor()
    await page.waitForTimeout(HOLD)
    check(
      made.saves === 0 && (await page.getByText('Draft 1 of 2').isVisible()),
      `${at}: Undo in the 5 seconds sends nothing (${String(made.saves)} saves)`,
    )
    // Then each draft's own save, to the end.
    await save.tap()
    await undo.waitFor()
    await page.waitForTimeout(HOLD)
    await page.getByText('Draft 2 of 2').waitFor({ timeout: 10_000 })
    check(made.saves === 1, `${at}: the first draft saved, and "Draft 2 of 2" shows`)
    report(`${at}, the second draft`, await measure(page, '#page', true), true)
    await save.tap()
    await undo.waitFor()
    await page.waitForTimeout(HOLD)
    await page
      .getByRole('heading', { name: "You're ready for tomorrow." })
      .waitFor({ timeout: 10_000 })
    check(
      made.saves === 2 && (await page.getByRole('link', { name: 'Back to Today' }).isVisible()),
      `${at}: the last save ends on "You're ready for tomorrow." and "Back to Today"`,
    )
    check(
      await page.getByText('Saved to HubSpot at 4:12 pm').first().isVisible(),
      `${at}: the bar says "Saved to HubSpot at 4:12 pm"`,
    )
    report(`${at}, the end`, await measure(page, '#page', true), true)
    await shot(page, 'updates-390-done')
  }

  // The team, on a phone.
  await page.getByRole('tab', { name: /^The team/ }).tap()
  await page.getByText('Pat Sample').waitFor()
  await page.getByRole('button', { name: "Show Jo's projects" }).tap()
  await page.getByText('Wide World Importers').waitFor()
  report(`${at}, the team`, await measure(page, '#page', true), true)
  checkMarks(`${at}, Jo's projects`, await sectionMarks(page, `[data-person="${fx.JO.id}"]`), [
    'focus',
  ])
  await shot(page, `updates-390-${theme}-team`)
  await page.close()
}

/** The focused control's words. */
function focused(page) {
  return page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
}

/** Presses Tab (or Shift+Tab) until the focus is on a control with these words, or gives up. */
async function tabTo(page, words, back = false, most = 60) {
  for (let step = 0; step < most; step += 1) {
    if ((await focused(page)) === words) return true
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab')
  }
  return false
}

/** The focus on the page itself, as after the skip link. */
function fromThePage(page) {
  return page.evaluate(() => {
    document.getElementById('page')?.focus()
  })
}

/**
 * Where the focus is: its words, the draft card it is in (its project), and whether it is marked
 * as off.
 */
function focusOf(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    const card = element?.closest('[data-slot=draft-card]')
    return {
      tag: element?.tagName ?? '',
      words: element?.textContent?.trim() ?? '',
      inCard: Boolean(card),
      project: card?.getAttribute('data-project') ?? null,
      off: element?.getAttribute('aria-disabled') === 'true',
      disabled: Boolean(element?.matches(':disabled')),
    }
  })
}

function where(focus) {
  const marks = [focus.inCard ? 'in its card' : null, focus.off ? 'off' : null]
  if (focus.disabled) marks.push('disabled')
  return `${focus.tag} "${focus.words.slice(0, 40)}" ${marks.filter(Boolean).join(', ')}`.trim()
}

/**
 * Enter on a card's quick change, the focused button with these words. While its change is on
 * its way, the focus stays on that button in the card, marked as off and never `disabled`; then
 * a second Enter, which must send nothing more. Gives back the changes counted before the press,
 * and the card's project.
 */
async function pressQuickChange(page, made, at, words) {
  const start = await focusOf(page)
  check(
    start.words === words && start.inCard,
    `${at}: the focus is on "${words}" (${where(start)})`,
  )
  const before = made.changes
  await page.keyboard.press('Enter')
  await page.waitForTimeout(WHILE_IT_WAITS)
  const waiting = await focusOf(page)
  check(
    waiting.tag === 'BUTTON' &&
      waiting.project === start.project &&
      waiting.off &&
      !waiting.disabled,
    `${at}: while "${words}" is on its way, its button keeps the focus, marked as off (${where(waiting)})`,
  )
  await page.keyboard.press('Enter')
  return { before, project: start.project }
}

/** A quick change by Enter: the same button then says `then`, with the focus still on it. */
async function quickChange(page, made, at, words, then) {
  const { before, project } = await pressQuickChange(page, made, at, words)
  // In the pressed button's own card: the other card has its own "Keep the old one". If it never
  // comes, the check under it says where the focus is.
  await page
    .locator(`[data-slot=draft-card][data-project="${String(project)}"]`)
    .locator('button:not([aria-disabled=true])', { hasText: then })
    .first()
    .waitFor({ timeout: 10_000 })
    .catch(() => undefined)
  await page.waitForTimeout(200)
  const after = await focusOf(page)
  check(
    after.words === then && after.project === project && !after.off,
    `${at}: "${words}" becomes "${then}", with the focus still on it (${where(after)})`,
  )
  check(
    made.changes === before + 1,
    `${at}: "${words}" sent one change, and the second Enter nothing more (${String(made.changes - before)})`,
  )
}

/** A card's four quick changes by keyboard at 1440, then Edit and the save. */
async function checkKeyboard(browser) {
  const at = '1440 keyboard'
  const { page, server: made } = await newPage(browser, LAPTOP, 'light')
  await open(page)
  await fromThePage(page)
  check(await tabTo(page, "Don't fill"), `${at}: Tab reaches "Don't fill"`)
  await quickChange(page, made, at, "Don't fill", 'Fill it')
  await quickChange(page, made, at, 'Fill it', "Don't fill")
  check(await tabTo(page, 'Keep the old one'), `${at}: Tab reaches "Keep the old one"`)
  await quickChange(page, made, at, 'Keep the old one', 'Use the draft')
  await quickChange(page, made, at, 'Use the draft', 'Keep the old one')

  await fromThePage(page)
  check(await tabTo(page, 'Edit'), `${at}: Tab reaches the first draft's Edit`)
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Edit the update' })
  await dialog.waitFor()
  check(
    await page.evaluate(() => document.activeElement?.tagName === 'TEXTAREA'),
    `${at}: Edit opens with the focus in the update's words`,
  )
  await page.keyboard.press('End')
  await page.keyboard.type(' Their board meets on 4 Feb.')
  // "No next action" by keyboard: Space turns the next action's three boxes off, and on again.
  const tick = dialog.getByRole('checkbox', { name: 'No next action' })
  const what = dialog.getByRole('textbox', { name: 'What' })
  let reached = false
  for (let step = 0; step < 30 && !reached; step += 1) {
    await page.keyboard.press('Tab')
    reached = await tick.evaluate((box) => box === document.activeElement)
  }
  check(reached, `${at}: Tab reaches "No next action"`)
  await page.keyboard.press('Space')
  check(
    (await tick.getAttribute('aria-checked')) === 'true' && (await what.isDisabled()),
    `${at}: Space picks "No next action", and turns the next action's boxes off`,
  )
  await page.keyboard.press('Space')
  check(
    (await tick.getAttribute('aria-checked')) === 'false' && !(await what.isDisabled()),
    `${at}: Space again unpicks it, and the boxes are on again`,
  )
  check(await tabTo(page, 'Save changes'), `${at}: Tab reaches "Save changes" through the fields`)
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForTimeout(300)
  const back = await focused(page)
  check(back === 'Edit', `${at}: the focus comes back to Edit (${back})`)
  await page.getByText('Edited by you').first().waitFor()

  check(
    await tabTo(page, 'Save 2 updates to HubSpot', true),
    `${at}: Shift+Tab reaches "Save 2 updates to HubSpot"`,
  )
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Undo' }).waitFor()
  check((await focused(page)) === 'Undo', `${at}: Undo takes the focus`)
  await page.waitForTimeout(UNDO_GUARD)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Save 2 updates to HubSpot' }).waitFor()
  await page.waitForTimeout(200)
  const again = await focused(page)
  check(
    again === 'Save 2 updates to HubSpot' && made.saves === 0,
    `${at}: Esc undoes, nothing is sent, and the focus is back on the save (${again})`,
  )
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Undo' }).waitFor()
  await page.waitForTimeout(HOLD)
  await page.getByText('Saved to HubSpot at 4:12 pm').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(300)
  const done = await focused(page)
  check(
    done === 'See key projects' && made.saves === 1,
    `${at}: saved once, and the focus is on "See key projects" (${done})`,
  )
  check(
    await page.getByRole('heading', { name: "You're ready for tomorrow." }).isVisible(),
    `${at}: "You're ready for tomorrow."`,
  )
  report(`${at}, saved`, await measure(page, '#page', false), false)
  await shot(page, 'updates-1440-saved')
  await page.close()
}

/**
 * A card's four quick changes by keyboard at 390. "Keep the old one" confirms the old update at
 * once on a phone, so Undo takes the focus once its change is back, and Esc saves nothing.
 */
async function checkPhoneKeyboard(browser) {
  const at = '390 keyboard'
  const { page, server: made } = await newPage(browser, PHONE, 'light')
  await open(page)
  await fromThePage(page)
  check(await tabTo(page, "Don't fill"), `${at}: Tab reaches "Don't fill"`)
  await quickChange(page, made, at, "Don't fill", 'Fill it')
  await quickChange(page, made, at, 'Fill it', "Don't fill")

  check(await tabTo(page, 'Keep the old one'), `${at}: Tab reaches "Keep the old one"`)
  const { before } = await pressQuickChange(page, made, at, 'Keep the old one')
  await page.getByRole('button', { name: 'Undo' }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(200)
  const undo = await focused(page)
  check(
    undo === 'Undo' && made.changes === before + 1,
    `${at}: then Undo takes the focus for the 5 seconds, after one change (${undo}, ${String(made.changes - before)})`,
  )
  await page.waitForTimeout(UNDO_GUARD)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Confirm the old update' }).waitFor()
  await page.waitForTimeout(200)
  const back = await focused(page)
  check(
    back === 'Confirm the old update' && made.saves === 0,
    `${at}: Esc saves nothing, and the focus is on "Confirm the old update" (${back}, ${String(made.saves)} saves)`,
  )

  await fromThePage(page)
  check(await tabTo(page, 'Use the draft'), `${at}: Tab reaches "Use the draft"`)
  await quickChange(page, made, at, 'Use the draft', 'Keep the old one')
  check(made.saves === 0, `${at}: nothing was saved (${String(made.saves)} saves)`)
  await page.close()
}

const browser = await chromium.launch()
try {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      if (size === PHONE) await checkPhone(browser, theme)
      else await checkLaptop(browser, size, theme)
    }
  }
  await checkKeyboard(browser)
  await checkPhoneKeyboard(browser)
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
