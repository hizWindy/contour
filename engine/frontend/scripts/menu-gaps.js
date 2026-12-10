/**
 * PLAN-V33 T1-2's browser check: every row of the side menu the same distance from the next.
 *
 *   node scripts/menu-gaps.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/menu-gaps.js   # and a screenshot of each menu there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, as
 * a made-up Platform admin with every tick, so every project and page shows), opens Home in
 * Chromium 1440px wide, and measures the space from each row of the side menu to the next:
 *
 * 1. with a mouse, the menu open (with "To be developed" opened too) and folded to icons: every
 *    gap is 2px, and every row 32px tall (the account 48px, while the menu is open);
 * 2. on a touch screen (a coarse pointer, so the `touch:` sizes apply), open and folded: every gap
 *    is 4px, and every row 44px tall;
 *
 * apart from the two bigger gaps the menu keeps on purpose: above "To be developed" and above its
 * foot (Admin and the account). It also checks that the words of "To be developed" start where
 * the rows' words start, and that each row takes its own clicks: in each of the four menus, what
 * the browser finds at a row's middle, and 3px in from its top and its bottom, is that row (no
 * invisible box over it, like a folded group's name).
 *
 * Folded, it also checks (10 Dec 2026) that the menu is short: a project with several pages is one
 * icon, which opens its pages in a list to the right of the menu, and nothing reaches past the
 * menu's edge (the account's arrows did). It prints each gap, then "All checks passed." and code 0,
 * or the failed checks and code 1. The window is 1,600px tall, so the whole menu shows without
 * scrolling.
 *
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
const SIZE = { width: 1440, height: 1600 }
/** The gap between two rows, and a row's height (DESIGN.md "Touch", PLAN-V33 choice 7). */
const MOUSE = { gap: 2, row: 32 }
const TOUCH = { gap: 4, row: 44 }
/** The account at the foot is taller while the menu is open: its initials and two lines. */
const ACCOUNT_ROW = 48
/** Within this much, two measures are the same (the browser rounds to its device pixels). */
const NEAR = 0.5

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
  server: { host: '127.0.0.1', port: 5303, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5303/'
const { ALL_FEATURES } = await server.ssrLoadModule('/src/auth/can.ts')

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'platform_admin',
    apps: ['lead_finder', 'companies', 'dashboards'],
    features: ALL_FEATURES,
  },
  session: null,
}

/** Answers the website's API calls: who is signed in, and a 404 for the rest. */
async function answer(route) {
  const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '')
  if (path === '/auth/me') return route.fulfill({ status: 200, json: ME })
  return route.fulfill({
    status: 404,
    json: { title: 'Not found', status: 404, detail: 'Not in this check.', code: null },
  })
}

/**
 * The menu's rows, top to bottom, each with its name, its top and bottom, and where it sits:
 * "planned" for "To be developed" and its projects, "foot" for Admin and the account. `covered`
 * lists the points of the row where the browser finds something else on top (its middle, and 3px
 * in from its top and its bottom, all halfway across), with what it finds there.
 */
function rowsOf(page) {
  return page.evaluate(() => {
    const menu = document.querySelector('nav[aria-label="Main menu"]')
    if (!menu) return []
    const found = menu.querySelectorAll(
      '[data-sidebar=menu-button], [data-sidebar=menu-sub-button], button#menu-planned',
    )
    /** Something on the page, in a few words: its id, or its tag and its slot. */
    const named = (element) => {
      if (!element) return 'nothing'
      if (element.id) return `#${element.id}`
      const slot = element.getAttribute('data-sidebar') ?? element.getAttribute('data-slot')
      return `${element.tagName.toLowerCase()}${slot ? `[${slot}]` : ''}`
    }
    const rows = []
    for (const element of found) {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      if (rect.height === 0 || style.visibility === 'hidden' || style.display === 'none') continue
      const name = (
        element.getAttribute('aria-label') ??
        element.querySelector('span.truncate')?.textContent ??
        element.textContent ??
        ''
      ).trim()
      const where = element.closest('[data-sidebar=footer]')
        ? 'foot'
        : element.closest('[aria-labelledby=menu-planned]')
          ? 'planned'
          : 'main'
      const across = rect.left + rect.width / 2
      const covered = []
      for (const [point, down] of [
        ['top', rect.top + 3],
        ['middle', rect.top + rect.height / 2],
        ['bottom', rect.bottom - 3],
      ]) {
        const hit = document.elementFromPoint(across, down)
        if (!hit || !element.contains(hit)) covered.push(`its ${point} is under ${named(hit)}`)
      }
      rows.push({
        name: name.replace(/\s+/g, ' ').slice(0, 40),
        top: rect.top,
        bottom: rect.bottom,
        height: rect.height,
        where,
        planned: element.id === 'menu-planned',
        account: (element.getAttribute('aria-label') ?? '').startsWith('Account menu'),
        covered,
      })
    }
    return rows.sort((one, other) => one.top - other.top)
  })
}

/** Where the words start: Home's, and those of "To be developed". */
function wordsOf(page) {
  return page.evaluate(() => {
    const menu = document.querySelector('nav[aria-label="Main menu"]')
    const home = menu?.querySelector('a[href="/"] span.truncate')
    const planned = [...(menu?.querySelectorAll('button#menu-planned span') ?? [])].find(
      (span) => span.textContent === 'To be developed',
    )
    return {
      home: home ? home.getBoundingClientRect().left : null,
      planned: planned ? planned.getBoundingClientRect().left : null,
    }
  })
}

/**
 * Checks each gap from a row to the next, each row's height, and that each row takes its own
 * clicks. A gap into "To be developed" and into the foot is the bigger gap on purpose: it only has
 * to be bigger. Folded to icons, the account is an icon like the others.
 */
function checkGaps(rows, sizes, at, folded = false) {
  check(rows.length > 10, `${at}: ${rows.length.toString()} rows in the menu`)
  let even = 0
  let between = 0
  for (let index = 1; index < rows.length; index += 1) {
    const before = rows[index - 1]
    const row = rows[index]
    const gap = row.top - before.bottom
    const into =
      row.where === 'foot' && before.where !== 'foot'
        ? 'the foot'
        : row.where === 'planned' && before.where === 'main'
          ? '"To be developed"'
          : null
    const words = `${at}: ${before.name} to ${row.name}: ${gap.toFixed(1)}px`
    if (into) {
      check(gap > sizes.gap + NEAR, `${words}, the bigger gap above ${into}`)
    } else {
      const same = Math.abs(gap - sizes.gap) <= NEAR
      check(same, words)
      between += 1
      if (same) even += 1
    }
  }
  console.log(
    `      ${at}: ${even.toString()} of ${between.toString()} gaps are ${sizes.gap.toString()}px`,
  )
  const wrong = rows.filter(
    (row) => Math.abs(row.height - (row.account && !folded ? ACCOUNT_ROW : sizes.row)) > NEAR,
  )
  check(
    wrong.length === 0,
    `${at}: every row is ${sizes.row.toString()}px tall${wrong.length > 0 ? `, but ${wrong.map((row) => `${row.name} is ${row.height.toFixed(1)}px`).join(', ')}` : ''}`,
  )
  // Each row takes its own clicks: nothing sits over it, seen or not.
  for (const row of rows) {
    if (row.covered.length > 0) check(false, `${at}: ${row.name}: ${row.covered.join(', ')}`)
  }
  const clear = rows.filter((row) => row.covered.length === 0).length
  check(
    clear === rows.length,
    `${at}: ${clear.toString()} of ${rows.length.toString()} rows take their own clicks (top, middle and bottom)`,
  )
}

/** Folded: what reaches past the menu's right edge (the rail, which straddles it, aside). */
function spillOf(page) {
  return page.evaluate(() => {
    const menu = document.querySelector('[data-slot=sidebar-container]')
    if (!menu) return ['no menu']
    const edge = menu.getBoundingClientRect().right
    const out = []
    for (const element of menu.querySelectorAll('svg, span, a, button, img')) {
      if (element.closest('[data-sidebar=rail]')) continue
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      if (rect.width === 0 || style.display === 'none' || style.visibility === 'hidden') continue
      if (rect.right > edge + 0.5) {
        const name = element.getAttribute('aria-label') ?? element.getAttribute('class') ?? ''
        out.push(
          `${element.tagName.toLowerCase()} ${name.slice(0, 40)} ends ${(rect.right - edge).toFixed(1)}px past it`,
        )
      }
    }
    return out
  })
}

/**
 * Folded: each project with several pages is one icon. The Lead Finder's opens a list of its pages
 * to the right of the menu, and Escape shuts it.
 */
async function checkFoldedProject(page, kind) {
  const menu = page.getByRole('navigation', { name: 'Main menu' })
  const groups = menu.getByRole('group').filter({ hasNot: page.locator('#menu-planned') })
  for (const name of ['Assistant', 'Lead Finder']) {
    const group = menu.getByRole('group', { name, exact: true })
    const links = await group.getByRole('link').count()
    const icons = await group.getByRole('button').count()
    check(
      links === 0 && icons === 1,
      `${kind}, folded: ${name} is one icon (${icons.toString()} button, ${links.toString()} links)`,
    )
  }
  check((await groups.count()) > 0, `${kind}, folded: the projects are still groups`)
  const icon = menu.getByRole('button', { name: 'Lead Finder', exact: true })
  await icon.click()
  const list = page.getByRole('menu')
  await list.waitFor({ timeout: 5_000 })
  await page.waitForTimeout(300)
  const pages = await list.getByRole('menuitem').allTextContents()
  check(
    pages.length > 1,
    `${kind}, folded: the Lead Finder's list has its pages (${pages.join(', ')})`,
  )
  const edge = await page.locator('[data-slot=sidebar-container]').boundingBox()
  const box = await list.boundingBox()
  check(
    edge !== null && box !== null && box.x >= edge.x + edge.width - 0.5,
    `${kind}, folded: the list opens to the right of the menu (${box?.x.toFixed(1) ?? '?'}px, the menu ends at ${edge ? (edge.x + edge.width).toFixed(1) : '?'}px)`,
  )
  // The list sits outside the menu, so this one is a corner of the page.
  if (SHOTS) {
    await page.screenshot({
      path: join(SHOTS, `menu-${kind}-folded-list.png`),
      clip: { x: 0, y: 0, width: 360, height: 640 },
    })
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check((await page.getByRole('menu').count()) === 0, `${kind}, folded: Escape shuts the list`)
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  const menu = page.locator('[data-slot=sidebar-container]')
  await menu.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** Opens Home, and the side menu's "To be developed" row. */
async function open(page) {
  await page.route('**/api/v1/**', answer)
  await page.goto(base)
  await page.getByRole('navigation', { name: 'Main menu' }).waitFor({ timeout: 30_000 })
  await page.getByRole('group', { name: 'Lead Finder' }).waitFor()
  // The account row comes once "who is signed in" is in.
  await page.getByRole('button', { name: /^Account menu/ }).waitFor()
  await page.waitForTimeout(400)
}

async function measure(page, sizes, kind) {
  const planned = page.getByRole('button', { name: /^To be developed/ })
  if ((await planned.getAttribute('aria-expanded')) === 'false') await planned.click()
  // The list fades in and settles over 250ms.
  await page.waitForTimeout(400)
  checkGaps(await rowsOf(page), sizes, `${kind}, open`)
  const words = await wordsOf(page)
  check(
    words.home !== null &&
      words.planned !== null &&
      Math.abs(words.home - words.planned) <= NEAR + 0.5,
    `${kind}, open: "To be developed" starts at ${words.planned?.toFixed(1) ?? '?'}px, the rows' words at ${words.home?.toFixed(1) ?? '?'}px`,
  )
  await shot(page, `menu-${kind}-open`)

  // Folded to icons: the top bar's button folds the menu on a laptop.
  await page.getByRole('button', { name: 'Show or hide the menu' }).click()
  await page.waitForTimeout(500)
  const state = await page.locator('[data-slot=sidebar]').getAttribute('data-state')
  check(state === 'collapsed', `${kind}: the menu folds to icons`)
  const folded = await rowsOf(page)
  checkGaps(folded, sizes, `${kind}, folded`, true)
  // One icon a project, not one a page: about 13 rows, not 23 (10 Dec 2026).
  check(folded.length <= 14, `${kind}, folded: ${folded.length.toString()} icons, 14 at most`)
  const spill = await spillOf(page)
  check(
    spill.length === 0,
    `${kind}, folded: nothing reaches past the menu's edge${spill.length > 0 ? `, but ${spill.join('; ')}` : ''}`,
  )
  await shot(page, `menu-${kind}-folded`)
  await checkFoldedProject(page, kind)
}

const browser = await chromium.launch()
try {
  const mouse = await browser.newPage({ viewport: SIZE })
  await open(mouse)
  await measure(mouse, MOUSE, 'mouse')
  await mouse.close()

  // A touch screen at the same width: the `touch:` sizes come from a coarse pointer.
  const context = await browser.newContext({ viewport: SIZE, isMobile: true, hasTouch: true })
  const touch = await context.newPage()
  await open(touch)
  const coarse = await touch.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  check(coarse, 'touch: the window has a coarse pointer, so the touch sizes apply')
  if (coarse) await measure(touch, TOUCH, 'touch')
  await context.close()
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
