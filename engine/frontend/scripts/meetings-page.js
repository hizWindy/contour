/**
 * The browser check for Client meetings' header and controls (Al-khair's ask of 20 Dec 2026: Sync
 * at the top beside New pre-read, New pre-read the main button, and a phone with no empty spaces).
 *
 *   node scripts/meetings-page.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/meetings-page.js   # and screenshots there, light and dark
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, as
 * a made-up Platform admin, with made-up meetings), opens Assistant, Meetings in Chromium at 1440
 * by 900 and 1280 by 800, and on phones (with a finger) at 390 by 844, 375 by 667 and 360 by 740,
 * and checks:
 *
 * 1. New pre-read and Sync are in the header, New pre-read first, and New pre-read is the page's
 *    one Navy button; the toolbar has no Sync, and "Checked …" is right under the header;
 * 2. on a laptop, the two buttons sit side by side and the toolbar's controls on one row;
 * 3. on a phone, the header's buttons fill its width (side by side, or one under the other when
 *    they can't fit), and so does each control of the toolbar: Upcoming or Past, whose meetings,
 *    the Owner list and the search, with each choice's segments filling their control;
 * 4. nothing scrolls sideways, and on a phone every button, choice, list and box is at least 44px
 *    tall.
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
const LAPTOPS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
]
const PHONES = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
  { width: 360, height: 740 },
]
/** A control's smallest height on touch (DESIGN.md "Touch"). */
const TAP = 44
/** How far two edges may be apart and still count as level: half a pixel, rounded. */
const LEVEL = 1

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
  server: { host: '127.0.0.1', port: 5319, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5319/'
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

const HOUR = 60 * 60 * 1000
const NOW = Date.now()
const iso = (ms) => new Date(ms).toISOString()

function item(id, changes = {}, meeting = {}) {
  return {
    meeting: {
      more_companies: false,
      id,
      company_id: '101',
      contact_ids: [],
      owner_id: 'o-1',
      title: 'Office walk-through',
      starts_at: iso(NOW + 2 * HOUR),
      ends_at: iso(NOW + 3 * HOUR),
      where: 'online',
      location: null,
      outcome: 'scheduled',
      notes: null,
      hubspot_url: null,
      ...meeting,
    },
    company_name: 'Sample Logistics Pty Ltd',
    group: 'today',
    form: null,
    notes_logged: false,
    typed: false,
    mine: true,
    ...changes,
  }
}

const form = (id, status) => ({ id, status, sent_at: null, sent_count: 0, sent_names: [] })

const ITEMS = [
  item('m1'),
  item(
    'm2',
    { company_name: 'Sample Freight Pty Ltd', group: 'tomorrow', form: form('f2', 'draft') },
    { company_id: '102', title: 'Fit-out budget', starts_at: iso(NOW + 26 * HOUR) },
  ),
  item(
    'm3',
    { company_name: 'Sample Health Pty Ltd', group: 'this_week', mine: false },
    {
      company_id: '103',
      owner_id: 'o-2',
      title: 'Workplace strategy',
      starts_at: iso(NOW + 50 * HOUR),
      where: 'in_person',
    },
  ),
]

const MEETINGS = {
  items: ITEMS,
  total: ITEMS.length,
  meetings_state: 'ready',
  sentence: null,
  who: 'all',
  linked: true,
  team_state: 'ready',
  team_names: ['Sales'],
  owners: [
    { id: 'o-1', name: 'Jo Sample' },
    { id: 'o-2', name: 'Mia Sample' },
  ],
  checked_at: iso(NOW - 10 * 60 * 1000),
  syncing: false,
  sync_problem: null,
}

async function answer(route) {
  const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '')
  if (path === '/auth/me') return route.fulfill({ json: ME })
  if (path === '/companies/meetings') return route.fulfill({ json: MEETINGS })
  return route.fulfill({
    status: 404,
    json: { title: 'Not found', status: 404, detail: 'Not here.', code: 'not_found' },
  })
}

async function open(browser, size, phone, dark = false) {
  const page = await browser.newPage({
    viewport: size,
    isMobile: phone,
    hasTouch: phone,
    colorScheme: dark ? 'dark' : 'light',
    serviceWorkers: 'block',
  })
  await page.addInitScript(
    (theme) => {
      window.localStorage.setItem('lead-finder-theme', theme)
    },
    dark ? 'dark' : 'light',
  )
  await page.route('**/api/v1/**', answer)
  await page.goto(`${base}assistant/meetings`)
  await page.getByText('Fit-out budget').first().waitFor({ timeout: 60_000 })
  await page
    .locator('#splash')
    .waitFor({ state: 'detached', timeout: 30_000 })
    .catch(() => undefined)
  await page.waitForTimeout(400)
  return page
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/** Where the header's buttons and the toolbar's controls are, and what the page says about them. */
function measure(page) {
  return page.evaluate(() => {
    const box = (element) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
    }
    const header = document.querySelector('[data-slot=page-header]')
    const buttons = header ? [...header.querySelectorAll('button')] : []
    const newPreRead = buttons.find((button) => button.textContent?.trim() === 'New pre-read')
    // Sync's button holds each of its words unseen, to keep its width: found by its own box.
    const sync = header?.querySelector('[data-slot=meetings-sync] button') ?? null
    const toolbar = document.querySelector('[data-slot=meetings-toolbar]')
    const groups = toolbar ? [...toolbar.querySelectorAll('[role=radiogroup]')] : []
    const controls = toolbar
      ? [
          ...groups.map((group) => ({ name: group.getAttribute('aria-label'), element: group })),
          {
            name: 'Owner',
            element: toolbar.querySelector('[role=combobox]'),
          },
          {
            name: 'Find a meeting',
            element: toolbar.querySelector('input[type=search]')?.parentElement ?? null,
          },
        ]
      : []
    const taps = [
      ...document.querySelectorAll(
        '#page button, #page [role=radio], #page [role=combobox], #page input',
      ),
    ]
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({
        words: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim(),
        height: element.getBoundingClientRect().height,
      }))
    // The smallest width each button can take, its words on one line.
    const smallest = (element) => {
      if (!element) return null
      const holder = element.closest('[data-slot=meetings-sync]') ?? element
      const kept = holder.getAttribute('style')
      holder.style.flex = 'none'
      holder.style.width = 'min-content'
      const width = holder.getBoundingClientRect().width
      if (kept === null) holder.removeAttribute('style')
      else holder.setAttribute('style', kept)
      return width
    }
    return {
      smallest: { newPreRead: smallest(newPreRead), sync: smallest(sync) },
      actions: box(newPreRead?.parentElement ?? null),
      newPreRead: box(newPreRead),
      sync: box(sync),
      navy: newPreRead?.getAttribute('data-variant') ?? null,
      navies: document.querySelectorAll('button[data-variant=default]').length,
      inToolbar: toolbar?.querySelector('[data-slot=meetings-sync]') !== null,
      lineAfterHeader: header?.nextElementSibling?.getAttribute('data-slot') ?? null,
      lineWords: document.querySelector('[data-slot=sync-line]')?.textContent ?? '',
      toolbar: box(toolbar),
      controls: controls.map(({ name, element }) => ({ name, ...box(element) })),
      segments: groups.map((group) => {
        const radios = [...group.querySelectorAll('[role=radio]')]
        const first = radios[0]?.getBoundingClientRect()
        const last = radios.at(-1)?.getBoundingClientRect()
        const rect = group.getBoundingClientRect()
        return {
          name: group.getAttribute('aria-label'),
          // The room left between the segments and the control's own edges (2px of padding each).
          before: first ? first.left - rect.left : null,
          after: last ? rect.right - last.right : null,
        }
      }),
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      taps,
    }
  })
}

const level = (a, b) => a !== null && b !== null && Math.abs(a - b) <= LEVEL

function headerChecks(seen, at) {
  check(
    seen.newPreRead !== null && seen.sync !== null,
    `${at}: New pre-read and Sync are both in the header`,
  )
  check(
    seen.newPreRead !== null &&
      seen.sync !== null &&
      (seen.newPreRead.right <= seen.sync.left || seen.newPreRead.bottom <= seen.sync.top),
    `${at}: New pre-read comes first, then Sync`,
  )
  check(
    seen.navy === 'default' && seen.navies === 1,
    `${at}: New pre-read is the page's one Navy button (${seen.navies.toString()} Navy)`,
  )
  check(!seen.inToolbar, `${at}: the toolbar has no Sync`)
  check(
    seen.lineAfterHeader === 'sync-line' && seen.lineWords.startsWith('Checked'),
    `${at}: "Checked …" is right under the header ("${seen.lineWords}")`,
  )
  check(!seen.sideways, `${at}: nothing scrolls sideways`)
}

async function laptopAt(browser, size) {
  const at = `at ${size.width.toString()}x${size.height.toString()}`
  const page = await open(browser, size, false)
  const seen = await measure(page)
  headerChecks(seen, at)
  check(
    seen.newPreRead !== null && seen.sync !== null && level(seen.newPreRead.top, seen.sync.top),
    `${at}: the two buttons sit side by side`,
  )
  const tops = seen.controls.map((control) => control.top)
  check(
    tops.length === 4 && tops.every((top) => Math.abs(top - (tops[0] ?? 0)) <= 6),
    `${at}: the toolbar's ${tops.length.toString()} controls sit on one row`,
  )
  await shot(page, `meetings-${size.width.toString()}x${size.height.toString()}`)
  await page.close()
}

async function phoneAt(browser, size) {
  const sized = `${size.width.toString()}x${size.height.toString()}`
  const at = `on a phone at ${sized}`
  const page = await open(browser, size, true)
  const seen = await measure(page)
  headerChecks(seen, at)

  // The header's buttons fill its width: side by side, the first from its left edge and the
  // second to its right edge; or one under the other, each the whole width.
  const { actions, newPreRead, sync, toolbar } = seen
  const sideBySide = newPreRead !== null && sync !== null && level(newPreRead.top, sync.top)
  const filled =
    actions !== null &&
    newPreRead !== null &&
    sync !== null &&
    toolbar !== null &&
    level(actions.left, toolbar.left) &&
    level(actions.right, toolbar.right) &&
    level(newPreRead.left, actions.left) &&
    level(sync.right, actions.right) &&
    (sideBySide || (level(newPreRead.right, actions.right) && level(sync.left, actions.left)))
  check(
    filled,
    `${at}: the header's buttons fill its width, ${sideBySide ? 'side by side' : 'one under the other'} (New pre-read ${newPreRead ? Math.round(newPreRead.right - newPreRead.left).toString() : '?'}px, Sync ${sync ? Math.round(sync.right - sync.left).toString() : '?'}px)`,
  )
  // Side by side, they share the width evenly: unless one of them needs more than half of it,
  // and then it has just what it needs.
  if (sideBySide && newPreRead !== null && sync !== null && actions !== null) {
    const half = (actions.right - actions.left - 8) / 2
    const widths = [newPreRead.right - newPreRead.left, sync.right - sync.left]
    const needs = [seen.smallest.newPreRead ?? 0, seen.smallest.sync ?? 0]
    const even = Math.abs((widths[0] ?? 0) - (widths[1] ?? 0)) <= LEVEL
    const fair = needs.some((need) => need > half + LEVEL)
      ? widths.some((width, index) => Math.abs(width - (needs[index] ?? 0)) <= LEVEL)
      : even
    check(
      fair,
      `${at}: the two buttons share the width evenly, or the one that needs more has just that (half is ${Math.round(half).toString()}px, they need ${needs.map((need) => Math.round(need).toString()).join(' and ')}px)`,
    )
  }

  for (const control of seen.controls) {
    check(
      toolbar !== null && level(control.left, toolbar.left) && level(control.right, toolbar.right),
      `${at}: ${control.name ?? 'a control'} fills its row (${control.left === undefined ? '?' : `${Math.round(control.left).toString()} to ${Math.round(control.right).toString()}px`})`,
    )
  }
  for (const segments of seen.segments) {
    check(
      segments.before !== null &&
        segments.after !== null &&
        segments.before <= 3 &&
        segments.after <= 3,
      `${at}: ${segments.name ?? 'a choice'}'s segments fill it, no space left at its ends`,
    )
  }
  const short = seen.taps.filter((tap) => tap.height < TAP - 0.5)
  check(
    short.length === 0,
    `${at}: every button, choice, list and box is at least ${TAP.toString()}px tall${short.length > 0 ? ` (${short.map((tap) => `${tap.words} ${Math.round(tap.height).toString()}px`).join(', ')})` : ''}`,
  )
  await shot(page, `meetings-${sized}`)
  await page.close()
}

const browser = await chromium.launch()
try {
  for (const size of LAPTOPS) await laptopAt(browser, size)
  for (const size of PHONES) await phoneAt(browser, size)

  // Dark, for the look only.
  if (SHOTS) {
    for (const [size, phone, name] of [
      [LAPTOPS[0], false, 'meetings-1440x900-dark'],
      [PHONES[0], true, 'meetings-390x844-dark'],
    ]) {
      const page = await open(browser, size, phone, true)
      await shot(page, name)
      await page.close()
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
