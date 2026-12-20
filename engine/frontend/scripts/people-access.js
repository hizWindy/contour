/**
 * PLAN-V35 T1-2's browser check: Admin, People with the new ticks, by keyboard and on a phone.
 *
 *   node scripts/people-access.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/people-access.js   # and screenshots there, light and dark
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, as
 * a made-up Platform admin, with three made-up people), opens Admin, People in Chromium at 1440 by
 * 900, 1280 by 800 and 390 by 844 (a phone, with a finger), and checks:
 *
 * 1. the page never scrolls sideways, nor the table: each row's quick actions are in view (20 Dec
 *    2026); Access is a short count, like "3 of 23 ticks", and "View access" lists the ticks that
 *    are on;
 * 2. Edit person, opened with the keyboard: the groups in the menu's order, Finance's line, every
 *    tick's words whole (none cut off), no sideways scroll in the panel, and a tick turned on with
 *    Space sends that tick;
 * 3. Add a person with Calendar only, with the keyboard alone (Tab, Enter, Space, arrows and
 *    typing): the new person is sent with the one tick and an invite (the way the form starts on,
 *    PLAN-V37), "Invite sent to …" shows, and the list then counts 1 tick, Calendar's;
 * 4. on the phone, every tick's row is at least 44px tall;
 * 5. while a change saves (the server holds its answer here), the role list and Position's Save
 *    keep the keyboard's focus, marked as off, and the list stays shut until the answer is in (a
 *    disabled one dropped the focus to the top of the page, PLAN-V38's review).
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

/**
 * The groups on the People tab, in the menu's order (PLAN-V35 choice 5), with the Strategy
 * meeting's right after the Assistant's (PLAN-V38 choice 1).
 */
const GROUPS = [
  'Reporting',
  'Companies',
  'Research',
  'Deals',
  'Assistant',
  'Strategy meeting',
  'Calendar',
  'Lead Finder',
  'Ops',
  'Finance',
]
const FINANCE_NOTE = 'Everyone can send their own claims.'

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
  server: { host: '127.0.0.1', port: 5307, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5307/'
const { ALL_FEATURES } = await server.ssrLoadModule('/src/auth/can.ts')

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'al@example.test',
    username: 'al',
    name: 'Al Sample',
    position: null,
    role: 'platform_admin',
    apps: ['lead_finder', 'companies', 'dashboards'],
    features: ALL_FEATURES,
  },
  session: null,
}

function person(id, name, changes = {}) {
  return {
    id,
    name,
    email: `${name.split(' ')[0].toLowerCase()}@example.test`,
    username: null,
    position: null,
    role: 'staff',
    apps: [],
    features: [],
    active: true,
    created_at: '2026-12-01T00:00:00Z',
    last_signed_in_at: null,
    hubspot_owner: null,
    hubspot: 'none',
    live_voice: false,
    ...changes,
  }
}

/** The people at the start of each page: an Admin, a Staff person and a Viewer. */
function startPeople() {
  return [
    person('aaaaaaaa-2222-3333-4444-555555555555', 'Aria Sample', {
      role: 'admin',
      features: ALL_FEATURES,
      position: 'Sales Manager',
    }),
    person('bbbbbbbb-2222-3333-4444-555555555555', 'Jo Sample', {
      features: ['companies.call_logs', 'finance.approve', 'finance.card_coding'],
    }),
    person('cccccccc-2222-3333-4444-555555555555', 'Val Sample', {
      role: 'viewer',
      features: ['companies.companies', 'ops.jobs', 'dashboards.ops'],
    }),
  ]
}

/**
 * A page's own fake server: its people, and what was sent. With `hold`, each change waits for
 * `release()` before it is answered, so the page can be looked at while it saves.
 */
function fakeServer({ hold = false } = {}) {
  const state = { people: startPeople(), sent: [], waiting: [] }
  const release = () => {
    for (const go of state.waiting.splice(0)) go()
  }
  const answer = async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, '')
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(ME)
    if (path === '/hubspot/owners') return json({ owners: [] })
    if (path === '/people' && request.method() === 'GET') return json(state.people)
    if (path === '/people' && request.method() === 'POST') {
      const body = request.postDataJSON()
      state.sent.push({ method: 'POST', body })
      // As the server answers (PLAN-V37): an invite by email, or a password to send yourself.
      const fields = { ...body }
      for (const sentOnly of ['invite', 'no_hubspot_user', 'password', 'days']) {
        delete fields[sentOnly]
      }
      const sentAt = new Date().toISOString()
      const endsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
      const invite = body.invite
        ? { sent_at: sentAt, ends_at: endsAt, ended: false, email_failed: false, can_copy: true }
        : null
      const made = person('dddddddd-2222-3333-4444-555555555555', body.name, { ...fields, invite })
      state.people = [...state.people, made]
      if (!body.invite) return json({ ...made, starting_password: 'amber cedar pine 42' }, 201)
      return json(
        {
          ...made,
          starting_password: null,
          invite_sent: {
            to: made.email,
            emailed: true,
            email_error: null,
            ends_at: endsAt,
            link: `${base}join#a-made-up-link`,
            new_link: true,
            // Not a Contour address, so the box asks to check it (PLAN-V37 choice 4).
            outside: true,
          },
        },
        201,
      )
    }
    const one = /^\/people\/([^/]+)$/.exec(path)
    if (one && request.method() === 'PATCH') {
      const body = request.postDataJSON()
      state.sent.push({ method: 'PATCH', body })
      if (hold) {
        await new Promise((resolve) => {
          state.waiting.push(resolve)
        })
      }
      state.people = state.people.map((item) => (item.id === one[1] ? { ...item, ...body } : item))
      return json(state.people.find((item) => item.id === one[1]))
    }
    return json(
      {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: null,
        request_id: 'P1',
      },
      404,
    )
  }
  return { state, answer, release }
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

async function open(page) {
  await page.goto(`${base}admin/people`)
  await page.getByRole('table', { name: 'People' }).waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)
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
    const labelled = element.getAttribute('aria-labelledby')
    const label =
      element.getAttribute('aria-label') ??
      (labelled ? document.getElementById(labelled)?.textContent : null) ??
      (element.id
        ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`)?.textContent
        : null) ??
      element.textContent ??
      ''
    return {
      role: element.getAttribute('role') ?? element.tagName.toLowerCase(),
      name: label.trim().replace(/\s+/g, ' '),
    }
  })
}

/**
 * Presses Tab until the focus is on the control named `name` (its start), or gives up and prints
 * where the focus went.
 */
async function tabTo(page, role, name, most = 80) {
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

/** The open panel's groups, its ticks, and anything cut off or scrolling sideways in it. */
function panelOf(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('[role=dialog]')
    if (!panel) return null
    const legends = [...panel.querySelectorAll('fieldset > legend')].map((legend) =>
      (legend.textContent ?? '').trim(),
    )
    const ticks = [...panel.querySelectorAll('fieldset label')].map((label) => {
      const rect = label.getBoundingClientRect()
      const words = label.querySelector('span')
      const box = label.querySelector('[role=checkbox]')
      const panelRect = panel.getBoundingClientRect()
      return {
        name: (label.textContent ?? '').trim(),
        height: rect.height,
        // The words are whole: nothing is clipped, and the row stays inside the panel.
        cut:
          (words ? words.scrollWidth > words.clientWidth + 1 : false) ||
          rect.right > panelRect.right + 1 ||
          rect.left < panelRect.left - 1,
        tapHeight: box ? Math.max(rect.height, box.getBoundingClientRect().height) : rect.height,
      }
    })
    const finance = [...panel.querySelectorAll('fieldset')].find(
      (group) => group.querySelector('legend')?.textContent === 'Finance',
    )
    const described = finance?.getAttribute('aria-describedby')
    const note = described ? document.getElementById(described) : null
    const noteRect = note?.getBoundingClientRect()
    return {
      legends,
      ticks,
      note: note?.textContent ?? null,
      noteSeen: Boolean(noteRect && noteRect.width > 0 && noteRect.height > 0),
      noteSize: note ? Number.parseFloat(getComputedStyle(note).fontSize) : 0,
      sideways: panel.scrollWidth > panel.clientWidth + 1,
    }
  })
}

/** The short Access in `name`'s row (20 Dec 2026: a count, like "3 of 23 ticks"). */
function accessOf(page, name) {
  return page.evaluate((who) => {
    const table = document.querySelector('table[aria-label="People"]')
    const row = [...(table?.querySelectorAll('tbody tr') ?? [])].find((item) =>
      (item.textContent ?? '').includes(who),
    )
    const short = row?.querySelector('[data-slot="access-short"]')
    return short ? (short.textContent ?? '').trim() : null
  }, name)
}

/** The ticks "View access" shows as on for `name`, opened and closed with a click and Esc. */
async function onTicksOf(page, name) {
  await page.getByRole('button', { name: `View ${name}'s access` }).click()
  const view = page.getByRole('dialog', { name: `${name}'s access` })
  await view.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(300)
  const ticks = await view.evaluate((node) =>
    [...node.querySelectorAll('[data-on="true"]')].map((item) =>
      (item.textContent ?? '').replace(/, on$/, ''),
    ),
  )
  const sideways = await view.evaluate((node) => node.scrollWidth > node.clientWidth + 1)
  await page.keyboard.press('Escape')
  await view.waitFor({ state: 'detached', timeout: 10_000 })
  return { ticks, sideways }
}

/** Whether the table scrolls sideways, and whether every row's last quick action is in view. */
function toolsInView(page) {
  return page.evaluate(() => {
    const table = document.querySelector('table[aria-label="People"]')
    const box = table?.parentElement
    if (!table || !box) return { sideways: true, cut: ['no table'] }
    const right = box.getBoundingClientRect().right
    const cut = [...table.querySelectorAll('[data-slot="row-tools"]')]
      .filter((tools) => tools.getBoundingClientRect().right > right + 1)
      .map((tools) => (tools.closest('tr')?.textContent ?? '').slice(0, 20))
    return { sideways: box.scrollWidth > box.clientWidth + 1, cut }
  })
}

async function checkPage(browser, size, kind, touch) {
  const context = await browser.newContext({ viewport: size, isMobile: touch, hasTouch: touch })
  const page = await context.newPage()
  const { state, answer } = fakeServer()
  await page.route('**/api/v1/**', answer)
  await open(page)

  check(!(await scrollsSideways(page)), `${kind}: the page doesn't scroll sideways`)
  const inView = await toolsInView(page)
  check(
    !inView.sideways && inView.cut.length === 0,
    `${kind}: the table doesn't scroll sideways, and every row's quick actions are in view ${inView.cut.join(', ')}`,
  )
  const total = String(ALL_FEATURES.length)
  check(
    (await accessOf(page, 'Aria Sample')) === 'Everything',
    `${kind}: an Admin's access reads "Everything"`,
  )
  const jo = await accessOf(page, 'Jo Sample')
  check(jo === `3 of ${total} ticks`, `${kind}: Jo's access reads "3 of ${total} ticks" (${jo})`)
  const val = await accessOf(page, 'Val Sample')
  check(val === `3 of ${total} ticks`, `${kind}: Val's access reads "3 of ${total} ticks" (${val})`)
  await shot(page, `people-${kind}`)
  const joTicks = await onTicksOf(page, 'Jo Sample')
  check(
    JSON.stringify(joTicks.ticks) ===
      JSON.stringify([
        'Call logs',
        'Approve claims and mark them paid',
        'Code the card statement',
      ]) && !joTicks.sideways,
    `${kind}: "View access" lists Jo's ticks, with no scroll to the side (${joTicks.ticks.join(', ')})`,
  )
  const valTicks = await onTicksOf(page, 'Val Sample')
  check(
    JSON.stringify(valTicks.ticks) === JSON.stringify(['Ops', 'Companies', 'See and update jobs']),
    `${kind}: "View access" lists Val's ticks, Reporting's Ops in Reporting's row (${valTicks.ticks.join(', ')})`,
  )

  // Edit person, with the keyboard.
  check(await tabTo(page, 'button', 'Edit Jo Sample'), `${kind}: Tab reaches "Edit Jo Sample"`)
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(500)
  let panel = await panelOf(page)
  check(
    JSON.stringify(panel?.legends) === JSON.stringify(GROUPS),
    `${kind}, Edit person: the groups are ${panel?.legends.join(', ') ?? 'missing'}`,
  )
  check(
    panel?.note === FINANCE_NOTE && panel.noteSeen && panel.noteSize >= 13,
    `${kind}, Edit person: Finance says "${panel?.note ?? ''}" at ${String(panel?.noteSize ?? 0)}px`,
  )
  check(
    panel?.ticks.length === ALL_FEATURES.length,
    `${kind}, Edit person: ${String(panel?.ticks.length)} ticks, one for each of the ${String(ALL_FEATURES.length)}`,
  )
  const cut = panel?.ticks.filter((tick) => tick.cut).map((tick) => tick.name) ?? []
  check(cut.length === 0, `${kind}, Edit person: every tick's words are whole ${cut.join(', ')}`)
  check(panel?.sideways === false, `${kind}, Edit person: the panel doesn't scroll sideways`)
  if (touch) {
    const small = panel?.ticks.filter((tick) => tick.tapHeight < TAP - 0.5) ?? []
    check(
      small.length === 0,
      `${kind}, Edit person: every tick's row is ${String(TAP)}px tall or more ${small
        .map((tick) => `${tick.name} ${tick.tapHeight.toFixed(0)}px`)
        .join(', ')}`,
    )
  }
  check(
    await tabTo(page, 'checkbox', 'Book meetings in Outlook'),
    `${kind}, Edit person: Tab reaches "Book meetings in Outlook"`,
  )
  await shot(page, `people-${kind}-edit-focus`)
  await page.keyboard.press('Space')
  await page.waitForTimeout(600)
  const patch = state.sent.find((item) => item.method === 'PATCH')
  check(
    JSON.stringify(patch?.body) ===
      JSON.stringify({
        features: [
          'companies.call_logs',
          'finance.approve',
          'finance.card_coding',
          'calendar.book',
        ],
      }),
    `${kind}, Edit person: Space sends the ticks they had and Calendar's (${JSON.stringify(patch?.body.features)})`,
  )
  check(!(await scrollsSideways(page)), `${kind}, Edit person: the page doesn't scroll sideways`)
  // The Finance group, where the eye lands for the new ticks.
  await page.getByRole('group', { name: 'Finance' }).scrollIntoViewIfNeeded()
  await shot(page, `people-${kind}-edit`)
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })

  // Add a person with Calendar only, with the keyboard alone. The "can use this now" toast goes
  // first: while one shows, Tab from the page's last control lands on it, and the toast gives the
  // focus back to where it was (the toast part's own rule, on every page), so Tab would go round.
  state.sent.length = 0
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'detached', timeout: 15_000 })
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    window.scrollTo(0, 0)
  })
  check(await tabTo(page, 'button', 'Add a person'), `${kind}: Tab reaches "Add a person"`)
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Add a person' }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(500)
  panel = await panelOf(page)
  check(
    JSON.stringify(panel?.legends) === JSON.stringify(GROUPS),
    `${kind}, Add a person: the groups are ${panel?.legends.join(', ') ?? 'missing'}`,
  )
  check(
    panel?.note === FINANCE_NOTE && panel.noteSeen,
    `${kind}, Add a person: Finance says "${panel?.note ?? ''}"`,
  )
  const cutNew = panel?.ticks.filter((tick) => tick.cut).map((tick) => tick.name) ?? []
  check(
    cutNew.length === 0,
    `${kind}, Add a person: every tick's words are whole ${cutNew.join(', ')}`,
  )

  let reached = await tabTo(page, 'combobox', 'HubSpot user')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.keyboard.type('No HubSpot')
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  reached = reached && (await tabTo(page, 'input', 'Name'))
  await page.keyboard.type('Pat Sample')
  reached = reached && (await tabTo(page, 'input', 'Email'))
  await page.keyboard.type('pat@example.test')
  // "No HubSpot user" starts on Call logs only: turn it off, then Calendar's on.
  reached = reached && (await tabTo(page, 'checkbox', 'Call logs'))
  await page.keyboard.press('Space')
  reached = reached && (await tabTo(page, 'checkbox', 'Book meetings in Outlook'))
  await page.keyboard.press('Space')
  await shot(page, `people-${kind}-add`)
  // The form starts on "Send an invite" (PLAN-V37), so its button says so.
  reached = reached && (await tabTo(page, 'button', 'Add and send the invite'))
  check(reached, `${kind}, Add a person: Tab reaches every field, tick and the button`)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  const post = state.sent.find((item) => item.method === 'POST')
  check(
    post?.body.name === 'Pat Sample' &&
      post.body.email === 'pat@example.test' &&
      post.body.no_hubspot_user === true &&
      post.body.invite === true &&
      JSON.stringify(post.body.features) === JSON.stringify(['calendar.book']),
    `${kind}, Add a person: sent Pat Sample with Calendar only and an invite (${JSON.stringify(post?.body.features)})`,
  )
  const said = page.getByText('Invite sent to pat@example.test.')
  check(
    (await said.count()) === 1 && (await said.isVisible()),
    `${kind}, Add a person: says "Invite sent to pat@example.test."`,
  )
  check(await tabTo(page, 'button', 'Done', 20), `${kind}, Add a person: Tab reaches "Done"`)
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })
  await page.waitForTimeout(400)
  const pat = await accessOf(page, 'Pat Sample')
  check(
    pat === `1 of ${String(ALL_FEATURES.length)} ticks`,
    `${kind}: the new person's access reads "1 of ${String(ALL_FEATURES.length)} ticks" (${pat})`,
  )
  const patTicks = await onTicksOf(page, 'Pat Sample')
  check(
    JSON.stringify(patTicks.ticks) === JSON.stringify(['Book meetings in Outlook']),
    `${kind}: "View access" lists Calendar's tick for the new person (${patTicks.ticks.join(', ')})`,
  )
  check(!(await scrollsSideways(page)), `${kind}: the page still doesn't scroll sideways`)
  await context.close()
}

/** The focused control's own words: its role and name, and whether it is marked as off. */
async function focusedNow(page) {
  const now = await focused(page)
  const off = await page.evaluate(() => document.activeElement?.getAttribute('aria-disabled'))
  return { ...now, off: off === 'true' }
}

/**
 * Edit person while a change saves: the role list, then Position's Save, each pressed with the
 * keyboard while the server holds its answer.
 */
async function checkSaving(browser, size, kind, touch) {
  const context = await browser.newContext({ viewport: size, isMobile: touch, hasTouch: touch })
  const page = await context.newPage()
  const { state, answer, release } = fakeServer({ hold: true })
  await page.route('**/api/v1/**', answer)
  await open(page)
  await page.getByRole('button', { name: 'Edit Jo Sample' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(500)

  // The role list: Staff to Viewer, with Enter, the down arrow and Enter.
  await sheet.getByRole('combobox', { name: 'Role' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('listbox').waitFor({ timeout: 5_000 })
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  check(
    state.sent.length === 1 && state.sent[0].body.role === 'viewer',
    `${kind}, saving: the role list sends Viewer (${JSON.stringify(state.sent[0]?.body.role)})`,
  )
  let now = await focusedNow(page)
  check(
    now.role === 'combobox' && now.name === 'Role' && now.off,
    `${kind}, saving: the role list keeps the focus, marked as off (${now.role} "${now.name}")`,
  )
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  check(
    (await page.getByRole('listbox').count()) === 0 && state.sent.length === 1,
    `${kind}, saving: the list stays shut meanwhile, and nothing more is sent`,
  )
  release()
  await page.waitForTimeout(600)
  now = await focusedNow(page)
  check(
    now.role === 'combobox' && now.name === 'Role' && !now.off,
    `${kind}, saved: the focus is still on the role list, ready again (${now.role} "${now.name}")`,
  )

  // Position's Save: typed, then Tab and Enter.
  await sheet.getByLabel('Position', { exact: true }).focus()
  await page.keyboard.type('Sales Lead')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  check(
    JSON.stringify(state.sent[1]?.body) === JSON.stringify({ position: 'Sales Lead' }),
    `${kind}, saving: Position's Save sends it (${JSON.stringify(state.sent[1]?.body)})`,
  )
  now = await focusedNow(page)
  check(
    now.role === 'button' && now.name === 'Save' && now.off,
    `${kind}, saving: Position's Save keeps the focus, marked as off (${now.role} "${now.name}")`,
  )
  release()
  await page.waitForTimeout(600)
  now = await focusedNow(page)
  check(
    now.role === 'button' && now.name === 'Save',
    `${kind}, saved: the focus is still on Position's Save (${now.role} "${now.name}")`,
  )
  await context.close()
}

const browser = await chromium.launch()
try {
  await checkPage(browser, LAPTOP, '1440x900', false)
  await checkPage(browser, SMALL_LAPTOP, '1280x800', false)
  await checkPage(browser, PHONE, 'phone', true)
  await checkSaving(browser, LAPTOP, '1440x900', false)
  await checkSaving(browser, PHONE, 'phone', true)

  // Dark, for the look: Edit person open on Finance, saved only.
  if (SHOTS) {
    for (const [size, name, mobile] of [
      [LAPTOP, 'people-1440x900-dark', false],
      [PHONE, 'people-phone-dark', true],
    ]) {
      const page = await browser.newPage({
        viewport: size,
        colorScheme: 'dark',
        isMobile: mobile,
        hasTouch: mobile,
      })
      await page.addInitScript(() => {
        window.localStorage.setItem('lead-finder-theme', 'dark')
      })
      await page.route('**/api/v1/**', fakeServer().answer)
      await open(page)
      await page.getByRole('button', { name: 'Edit Jo Sample' }).click()
      await page.getByRole('dialog').waitFor({ timeout: 10_000 })
      await page.waitForTimeout(500)
      await page.getByRole('group', { name: 'Finance' }).scrollIntoViewIfNeeded()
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
