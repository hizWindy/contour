/**
 * PLAN-V36 T4-3's browser check: Companies' one search and the "Prep a call" dialog.
 *
 *   node scripts/companies-search.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/companies-search.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from made-up companies and people), opens /companies in Chromium, and checks:
 *
 * 1. at 1440 by 900: "Prep a call" sits in the header by "Sync with HubSpot", with the one-time
 *    hint "Prep a call moved here" beside it; "Search companies" is at the top of the list and as
 *    wide as it; the dialog is 576px wide near the top; nothing scrolls sideways or is cut off;
 * 2. by keyboard alone, at 1440 by 900: / puts the cursor in the search; a person's name there
 *    offers "Prep a call with Jason Reeds", reached with Tab, and Enter opens their call prep; Tab
 *    back to "Prep a call" and Enter opens "Who are you calling?" with the cursor in its box; Down
 *    and Enter pick a company, and the focus goes on to the call prep panel; the hint is gone and
 *    stays gone after a reload;
 * 3. on a phone (390 by 844): "Prep a call" is a full-width button under the title, with the hint
 *    under it and the search under that; the dialog fills the screen with the box at the top;
 *    every button and box there is at least 44px each way; the browser's Back closes it and
 *    Companies stays (PLAN-V36 T4-4); and a tap on a match opens call prep.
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
const LAPTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
/** The dialog's width from a tablet up (`sm:max-w-xl`). */
const DIALOG_WIDTH = 576
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44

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

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'staff',
    apps: ['companies'],
    features: ['companies.companies', 'companies.call_prep'],
  },
  session: null,
  platform_admin_name: 'Al Sample',
  first_sign_in: false,
}

function row(changes) {
  return {
    key: '101',
    name: 'ABC Logistics',
    domain: 'abclogistics.com.au',
    city: 'Perth',
    industry: 'Logistics and Supply Chain',
    staff: 300,
    owner: 'Levi',
    last_talk: '2026-10-01',
    next_lease_end: '2027-06-30',
    deal: 'open',
    source: 'hubspot',
    lead_result: null,
    lead_score: null,
    ...changes,
  }
}

const ROWS = [
  row({}),
  row({
    key: '102',
    name: 'Northwind Freight',
    domain: 'northwind.com.au',
    city: 'Melbourne',
    owner: 'Jo Sample',
    deal: 'none',
  }),
  row({ key: '103', name: 'Zed Mining', domain: 'zed.com.au', city: 'Brisbane', owner: null }),
]

const SEARCH = {
  people: [
    {
      id: '201',
      name: 'Jason Reeds',
      title: 'Head of Operations',
      company_key: '101',
      company_name: 'ABC Logistics',
    },
  ],
  companies: [
    { key: '101', name: 'ABC Logistics', city: 'Perth', industry: 'Logistics', source: 'hubspot' },
  ],
}

const FACTS = {
  company_key: '101',
  company_name: 'ABC Logistics',
  city: 'Perth',
  industry: 'Logistics and Supply Chain',
  staff: 300,
  owner: 'Levi',
  deal: 'open',
  next_lease_end: '2027-06-30',
  last_talk: '2026-10-01',
  hubspot_url: null,
  person: { id: '201', name: 'Jason Reeds', title: 'Head of Operations' },
  phone: '+61 8 9000 1234',
  last_call: null,
  facts: [],
  people: [
    {
      id: '201',
      name: 'Jason Reeds',
      title: 'Head of Operations',
      phone: null,
      last_activity: null,
    },
  ],
  people_status: 'ready',
  prep_enabled: false,
  names_ok: true,
  prep_cap_usd: '0.25',
}

const SYNC = {
  id: 2,
  mode: 'auto',
  trigger: 'schedule',
  status: 'done',
  changed_since: null,
  companies_read: 120,
  deals_read: 40,
  owners_read: 5,
  companies_saved: 120,
  offices_saved: 150,
  deals_saved: 40,
  deals_skipped: 0,
  companies_removed: 0,
  deals_removed: 0,
  profiles_rebuilt: 120,
  people_saved: 0,
  profiles_done: 0,
  profiles_total: 0,
  profiles_skipped: false,
  error: null,
  warnings: [],
  started_at: new Date(Date.now() - 3_600_000).toISOString(),
  finished_at: new Date(Date.now() - 3_500_000).toISOString(),
}

/** Answers the website's API calls: who is signed in, the list, its search and call prep. */
async function answer(route) {
  const request = route.request()
  const url = new URL(request.url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json(ME)
  if (path === '/hubspot/syncs') return json([SYNC])
  if (path === '/companies') {
    // The list finds by name, as the server does (by name, website or industry).
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    const items = ROWS.filter((item) => item.name.toLowerCase().includes(q))
    return json({ total: items.length, items, leads_shown: false })
  }
  if (path === '/companies/facets') {
    return json({
      cities: [
        { value: 'Perth', count: 1 },
        { value: 'Melbourne', count: 1 },
        { value: 'Brisbane', count: 1 },
      ],
      owners: [
        { value: 'Levi', count: 1 },
        { value: 'Jo Sample', count: 1 },
      ],
      leads_shown: false,
    })
  }
  if (path === '/companies/search') return json(SEARCH)
  if (path === '/companies/preps/today') return json([])
  if (path === '/companies/101/facts') return json(FACTS)
  if (path === '/companies/preps' && request.method() === 'POST') {
    return json(
      {
        title: 'Call prep is off',
        status: 409,
        code: 'prep_off',
        detail: 'Call scripts are switched off.',
      },
      409,
    )
  }
  return json(
    { title: 'Not found', status: 404, detail: 'Not in this check.', code: null, request_id: 'T4' },
    404,
  )
}

async function open(page) {
  await page.goto(`${base}companies`)
  await page.getByRole('heading', { level: 1, name: 'Companies' }).waitFor({ timeout: 30_000 })
  await page.getByText('ABC Logistics').first().waitFor({ timeout: 30_000 })
  // Fades in.
  await page.waitForTimeout(500)
}

/**
 * What scrolls sideways or is cut off, inside `root`, and every control under 44px each way
 * (counted only where `taps` is asked for: a phone).
 */
function measure(page, root, taps) {
  return page.evaluate(
    ({ root, taps, tap }) => {
      const boxes = [...document.querySelectorAll(root)]
      const width = document.documentElement.clientWidth
      const cut = []
      const small = []
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      for (const box of boxes) {
        for (const element of [box, ...box.querySelectorAll('*')]) {
          // Hidden for the eye: ours (.sr-only) and cmdk's own label.
          if (element.closest('.sr-only, [cmdk-label], [inert], [aria-hidden=true]')) continue
          const rect = element.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) continue
          const style = getComputedStyle(element)
          const clips = ['hidden', 'clip'].includes(style.overflowX)
          if (rect.right > width + 1 || rect.left < -1)
            cut.push(`${named(element)} runs past the edge`)
          else if (clips && element.scrollWidth > element.clientWidth + 1)
            cut.push(`${named(element)} is cut off`)
          const control = element.matches('button, input, select, textarea, a[data-slot=button]')
          if (taps && control && (rect.height < tap - 0.5 || rect.width < tap - 0.5)) {
            small.push(`${named(element)} is ${Math.round(rect.width)}x${Math.round(rect.height)}`)
          }
        }
      }
      return {
        found: boxes.length > 0,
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

async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: whole })
}

/** The focused element's role and name, as a person with a screen reader would hear it. */
function focused(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return { name: '', role: '', inPanel: false }
    const label = element.getAttribute('aria-label')
    return {
      name: (label ?? element.textContent ?? '').trim().replace(/\s+/g, ' '),
      role: element.getAttribute('role') ?? element.tagName.toLowerCase(),
      inPanel: element.closest('[role=dialog]')?.getAttribute('aria-labelledby') !== null,
      dialog: element.closest('[role=dialog]')?.textContent?.slice(0, 40) ?? null,
    }
  })
}

/** Presses Tab (or Shift+Tab) until the focus is on `name`, at most `most` times. */
async function tabTo(page, name, { back = false, most = 40 } = {}) {
  for (let step = 0; step < most; step += 1) {
    if ((await focused(page)).name === name) return true
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab')
  }
  return (await focused(page)).name === name
}

const browser = await chromium.launch()
try {
  // --- A laptop: the look ---------------------------------------------------------------------
  const laptop = await browser.newPage({ viewport: LAPTOP })
  await laptop.route('**/api/v1/**', answer)
  await open(laptop)
  const header = laptop.locator('[data-slot=page-header]')
  const prepButton = laptop.getByRole('button', { name: 'Prep a call', exact: true })
  const syncButton = laptop.getByRole('button', { name: 'Sync with HubSpot' })
  const prepBox = await prepButton.boundingBox()
  const syncBox = await syncButton.boundingBox()
  // The button with its hint: the hint comes first, so the pair starts right after Sync.
  const pairBox = await header.locator('[data-slot=prep-call]').boundingBox()
  check(
    (await header.locator('[data-slot=prep-call]').count()) === 1,
    'at 1440x900: "Prep a call" is in the header',
  )
  check(
    prepBox !== null &&
      syncBox !== null &&
      pairBox !== null &&
      Math.abs(prepBox.y + prepBox.height / 2 - (syncBox.y + syncBox.height / 2)) < 4 &&
      pairBox.x > syncBox.x &&
      pairBox.x - (syncBox.x + syncBox.width) < 24,
    `at 1440x900: "Prep a call" sits right by "Sync with HubSpot", on its line (from ${pairBox ? Math.round(pairBox.x) : 'none'}, Sync ends at ${syncBox ? Math.round(syncBox.x + syncBox.width) : 'none'})`,
  )
  const hint = laptop.getByText('Prep a call moved here')
  const hintBox = await hint.boundingBox()
  check(
    hintBox !== null && prepBox !== null && hintBox.x + hintBox.width <= prepBox.x + 1,
    'at 1440x900: the hint "Prep a call moved here" sits just left of the button',
  )
  const search = laptop.getByRole('searchbox', { name: /Search companies/ })
  const searchBox = await search.boundingBox()
  const tableBox = await laptop.getByRole('table', { name: 'Companies' }).boundingBox()
  check(
    searchBox !== null &&
      tableBox !== null &&
      Math.abs(searchBox.width - tableBox.width) <= 2 &&
      searchBox.y < tableBox.y,
    `at 1440x900: "Search companies" is above the list and as wide as it (${searchBox ? Math.round(searchBox.width) : 'none'} and ${tableBox ? Math.round(tableBox.width) : 'none'}px)`,
  )
  check(
    (await laptop.getByPlaceholder('Search companies').count()) === 1 &&
      (await laptop.getByText('Filter companies', { exact: true }).count()) === 0,
    'at 1440x900: the box says "Search companies", and "Filter companies" is gone',
  )
  report('at 1440x900, the page', await measure(laptop, '#page', false), false)
  await shot(laptop, 'companies-1440x900')

  // --- A laptop, by keyboard alone ------------------------------------------------------------
  await laptop.locator('body').click({ position: { x: 5, y: 890 } })
  await laptop.keyboard.press('/')
  check((await focused(laptop)).role === 'input', 'by keyboard: / puts the cursor in the search')
  check(
    await search.evaluate((element) => element === document.activeElement),
    'by keyboard: the focus is in "Search companies"',
  )
  await laptop.keyboard.type('Jason Reeds')
  await laptop.getByRole('heading', { name: 'No company matches "Jason Reeds".' }).waitFor()
  check(
    await laptop.getByText('Prep a call with Jason Reeds?').isVisible(),
    'by keyboard: a person\'s name offers "Prep a call with Jason Reeds?"',
  )
  await shot(laptop, 'companies-1440x900-person')
  check(
    await tabTo(laptop, 'Prep a call with Jason Reeds'),
    'by keyboard: Tab reaches "Prep a call with Jason Reeds"',
  )
  await laptop.keyboard.press('Enter')
  const personPanel = laptop.getByRole('dialog', { name: 'Jason Reeds' })
  await personPanel.waitFor()
  check(await personPanel.isVisible(), "by keyboard: Enter opens Jason Reeds's call prep")
  await laptop.waitForTimeout(400)
  await laptop.keyboard.press('Escape')
  await personPanel.waitFor({ state: 'detached' })

  // Back to the whole list, then Shift+Tab up to "Prep a call".
  await laptop.keyboard.press('/')
  await laptop.keyboard.press('Control+A')
  await laptop.keyboard.press('Backspace')
  await laptop.getByText('Zed Mining').waitFor()
  check(
    await tabTo(laptop, 'Prep a call', { back: true }),
    'by keyboard: Shift+Tab from the search reaches "Prep a call"',
  )
  await laptop.keyboard.press('Enter')
  const dialog = laptop.getByRole('dialog', { name: 'Who are you calling?' })
  await dialog.waitFor()
  await laptop.waitForTimeout(400)
  const box = dialog.getByRole('combobox', { name: /Who are you calling/ })
  check(
    await box.evaluate((element) => element === document.activeElement),
    'by keyboard: "Prep a call" opens "Who are you calling?" with the cursor in its box',
  )
  const placed = await dialog.boundingBox()
  check(
    placed !== null &&
      Math.abs(placed.width - DIALOG_WIDTH) < 1 &&
      placed.y < LAPTOP.height * 0.2 &&
      Math.abs(placed.x + placed.width / 2 - LAPTOP.width / 2) < 2,
    `at 1440x900: the dialog is ${DIALOG_WIDTH.toString()}px wide, centred, near the top (${placed ? `${Math.round(placed.width)}px at ${Math.round(placed.y)}` : 'none'})`,
  )
  await laptop.keyboard.type('abc')
  await dialog
    .getByRole('option', { name: /ABC Logistics/ })
    .first()
    .waitFor()
  check(
    (await dialog.getByRole('option', { name: /Jason Reeds/ }).count()) === 1 &&
      (await dialog.getByRole('option', { name: /^ABC Logistics/ }).count()) === 1,
    'by keyboard: the dialog finds a person and a company',
  )
  report('at 1440x900, the dialog', await measure(laptop, '[role=dialog]', false), false)
  await shot(laptop, 'companies-1440x900-dialog', false)
  await laptop.keyboard.press('ArrowDown')
  await laptop.keyboard.press('Enter')
  const companyPanel = laptop.getByRole('dialog', { name: 'Jason Reeds' })
  await companyPanel.waitFor()
  await dialog.waitFor({ state: 'detached' })
  await laptop.waitForTimeout(400)
  check(
    await companyPanel.evaluate((panel) => panel.contains(document.activeElement)),
    'by keyboard: Down and Enter pick the company, and the focus goes on to its call prep',
  )
  await laptop.keyboard.press('Escape')
  await companyPanel.waitFor({ state: 'detached' })
  check((await hint.count()) === 0, 'by keyboard: the hint is gone once "Prep a call" was used')
  await laptop.reload()
  await open(laptop)
  check(
    (await laptop.getByText('Prep a call moved here').count()) === 0,
    'after a reload: the hint stays gone',
  )
  await laptop.close()

  // --- A phone --------------------------------------------------------------------------------
  const phone = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
  await phone.route('**/api/v1/**', answer)
  await phone.goto(`${base}companies`)
  await phone.getByRole('heading', { level: 1, name: 'Companies' }).waitFor({ timeout: 30_000 })
  await phone.getByRole('list', { name: 'Companies' }).waitFor({ timeout: 30_000 })
  await phone.waitForTimeout(500)
  const title = await phone.getByRole('heading', { level: 1, name: 'Companies' }).boundingBox()
  const phonePrep = phone.getByRole('button', { name: 'Prep a call', exact: true })
  const phonePrepBox = await phonePrep.boundingBox()
  const pageBox = await phone.locator('#page').boundingBox()
  const phoneHint = await phone.getByText('Prep a call moved here').boundingBox()
  const phoneSearch = await phone.getByRole('searchbox', { name: /Search companies/ }).boundingBox()
  check(
    title !== null && phonePrepBox !== null && phonePrepBox.y > title.y + title.height - 1,
    'on a phone: "Prep a call" is under the title',
  )
  check(
    phonePrepBox !== null && pageBox !== null && phonePrepBox.width >= PHONE.width - 48,
    `on a phone: "Prep a call" is full width (${phonePrepBox ? Math.round(phonePrepBox.width) : 'none'}px of ${PHONE.width.toString()})`,
  )
  check(
    phoneHint !== null &&
      phonePrepBox !== null &&
      phoneSearch !== null &&
      phoneHint.y >= phonePrepBox.y + phonePrepBox.height - 1 &&
      phoneSearch.y >= phoneHint.y + phoneHint.height - 1,
    'on a phone: the hint is under the button, and the search under the hint',
  )
  report(
    'on a phone, the button, the hint and the search',
    await measure(phone, '[data-slot=prep-call], [role=search]', true),
    true,
  )
  report('on a phone, the page', await measure(phone, '#page', false), false)
  await shot(phone, 'companies-phone')

  await phonePrep.tap()
  const phoneDialog = phone.getByRole('dialog', { name: 'Who are you calling?' })
  await phoneDialog.waitFor()
  await phone.waitForTimeout(400)
  const filled = await phoneDialog.boundingBox()
  check(
    filled !== null &&
      filled.x <= 0.5 &&
      filled.y <= 0.5 &&
      filled.width >= PHONE.width - 1 &&
      filled.height >= PHONE.height - 1,
    'on a phone: the dialog fills the screen',
  )
  const phoneBox = phoneDialog.getByRole('combobox', { name: /Who are you calling/ })
  const phoneBoxAt = await phoneBox.boundingBox()
  check(
    phoneBoxAt !== null && phoneBoxAt.y < PHONE.height * 0.3,
    'on a phone: the box is at the top, above the keyboard',
  )
  await phoneBox.fill('jas')
  await phoneDialog.getByRole('option', { name: /Jason Reeds/ }).waitFor()
  report('on a phone, the dialog', await measure(phone, '[role=dialog]', true), true)
  await shot(phone, 'companies-phone-dialog', false)
  // The dialog fills the screen, so Back closes it, and never leaves Companies (PLAN-V36 T4-4).
  const before = phone.url()
  await phone.goBack()
  await phone.waitForTimeout(400)
  check(
    (await phoneDialog.count()) === 0 &&
      phone.url() === before &&
      (await phone.getByRole('heading', { level: 1, name: 'Companies' }).isVisible()),
    "on a phone: Back closes the dialog, and Companies stays",
  )
  await phonePrep.tap()
  await phoneDialog.waitFor()
  await phoneDialog.getByRole('combobox', { name: /Who are you calling/ }).fill('jas')
  await phoneDialog.getByRole('option', { name: /Jason Reeds/ }).tap()
  await phone.getByRole('dialog', { name: /Jason Reeds/ }).waitFor()
  check(true, 'on a phone: a tap on a match opens call prep')
  await phone.close()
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
