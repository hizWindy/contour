/**
 * PLAN-V38 T4-3's browser check: the meeting screen on its real route, with no backend. With
 * Part 6's texts (T6-1 and T6-4) on its first project.
 *
 *   node scripts/strategy-meeting.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/strategy-meeting.js   # and a screenshot of each size and theme
 *
 * It builds the website as people get it (into the system's temporary folder, so `dist` is left
 * alone), serves it on a free port and opens /strategy-meeting/meeting in Chromium. Every API call
 * is answered here, from the tests' made-up meeting
 * (`src/apps/strategy-meeting/meeting/fixtures.ts`): Tuesday 22 Dec 2026, half way through, at
 * 9:30 am Melbourne time, on Northwind, with AI's win plan and two news items (the panel's own,
 * from `src/apps/strategy-meeting/projects/fixtures.ts`). At 390, 768, 1280, 1366, 1440 and
 * 1920px wide, in light and in dark, it checks:
 *
 * 1. nothing scrolls sideways and nothing is cut off: on a project, on the next one, and on
 *    "Last meeting's actions";
 * 2. the project's name and its value are 36px, and every fact fits its own place;
 * 3. from 1280px three columns, the agenda, the project and So far; under it one column, with
 *    the agenda and So far behind the top bar;
 * 4. the top bar on the bar's glass;
 * 5. Talk: in "What did we agree?" from 1024px; under it a large button pinned at the bottom,
 *    solid, with the page's foot ending above it;
 * 6. on a phone and a tablet, every button, box and link is 44px tall or more;
 * 7. → moves to the next project (a tap on Next on a phone or a tablet), the agenda follows, and
 *    Esc asks before leaving;
 * 8. Northwind's win plan beside its update once the project's box is wide enough (48rem), else
 *    under it; its news under the update; neither has a link or a button, so the keyboard passes
 *    them by; and the next project, with neither, leaves no gap.
 *
 * Once, at 1366 by 768: the network drops, a typed note says it is saved here, and it is sent,
 * once, when the network is back; and with reduced motion the next project is there at once,
 * with no slide. And at 390 and 1366, a teammate with the Join tick alone is told only the person
 * running the meeting opens the screen, with the way back to Key projects, and asks nothing more.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: an API call it doesn't know gets a 404 here, and the dev server's own `/api` proxy
 * points at a closed port while it runs. Made-up names only.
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
const SIZES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]
const THEMES = ['light', 'dark']
/** A fingertip's room (DESIGN.md "Touch"). */
const TAP = 44
const NOTE = 'Jo calls the CFO on Monday'

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const near = (a, b, by = 1.5) => Math.abs(a - b) <= by

// The made-up meeting and Part 6's texts, read from the tests' own files.
const source = await createServer({
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
})
const fx = await source.ssrLoadModule('/src/apps/strategy-meeting/meeting/fixtures.ts')
const texts = await source.ssrLoadModule('/src/apps/strategy-meeting/projects/fixtures.ts')
const NOW = new Date(fx.IN_THE_MEETING)

// The website as people get it: built, then served.
const OUT = join(tmpdir(), 'contour-strategy-meeting-check')
await build({ root: ROOT, logLevel: 'error', build: { outDir: OUT, emptyOutDir: true } })
const server = await preview({
  root: ROOT,
  logLevel: 'error',
  build: { outDir: OUT },
  preview: { host: '127.0.0.1', port: 5312, strictPort: false },
})
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5312/'

const ME = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'staff',
    // The Strategy meeting's tick alone: Talk's voice tool comes with the meeting.
    apps: ['strategy_meeting'],
    features: ['strategy_meeting.run'],
  },
  session: null,
  platform_admin_name: 'Al Sample',
  first_sign_in: false,
}

/** Where the meeting's week is: its day. */
const WEEK = {
  phase: 'day',
  meeting_on: fx.MEETING_ON,
  meeting_at: '2026-12-21T22:00:00Z',
  meeting_open: true,
  projects: 18,
  ready: 12,
  people: 6,
  people_ready: 4,
  mine: 2,
  mine_ready: 2,
  to_check: 0,
  minutes_to_send: false,
  my_actions_this_week: 3,
  can_run: true,
  ready_words: 'Ready means updated, or nothing new since the last update.',
  // This quarter's key projects, BD and CR: A$3.3M (Part 7).
  quarter_cents: 330_000_000,
}

/** Northwind's news (T6-4), about Northwind Logistics. */
function northwindNews() {
  const news = texts.projectNews()
  return {
    ...news,
    items: news.items.map((item) => ({
      ...item,
      what: item.what.replace('Northwind Traders', 'Northwind Logistics'),
    })),
  }
}

/**
 * The meeting half way, back on Northwind to finish it: its "Talk first" reason, a late next
 * action, not yet marked discussed, and AI's win plan and news (Part 6). The next project has
 * neither.
 */
function startingMeeting() {
  const under = fx.meetingUnderWay()
  return {
    ...under,
    at_step: 1,
    step_words: `2 of ${String(under.steps)}`,
    items: under.items.map((item) =>
      item.step === 1
        ? {
            ...item,
            discussed: false,
            win_plan: texts.winPlan(),
            news: northwindNews(),
            in_the_news: true,
          }
        : item,
    ),
  }
}

/**
 * The first reads of the tab's other pages, which the app makes while the browser is idle
 * (`src/shell/warm-module.ts`). On the built site they come within seconds. They are answered
 * "not found", which the warm-up lets go, and aren't counted as unknown.
 */
const WARM_READS = new Set([
  'GET /strategy-meeting/updates',
  'GET /strategy-meeting/updates/team',
  'GET /strategy-meeting/actions',
  'GET /strategy-meeting/meetings',
])

/**
 * A fake server for one page: the meeting's moves and notes, as the real one keeps them. While
 * the network is `down`, every call fails as it does with no network.
 */
function serverFor(unknown) {
  const state = { meeting: startingMeeting(), steps: [], notes: [], down: false }
  const answer = async (route) => {
    const request = route.request()
    if (state.down) return route.abort('internetdisconnected')
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(ME)
    if (path === '/strategy-meeting/now') return json(WEEK)
    if (path === '/strategy-meeting/meetings/current') {
      return json({ meeting: state.meeting, can_run: true })
    }
    const one = /^\/strategy-meeting\/meetings\/([^/]+)(\/.*)?$/.exec(path)
    const meeting = state.meeting
    if (one && one[1] === meeting.id) {
      if (one[2] === '/step' && method === 'PUT') {
        const body = request.postDataJSON()
        state.steps.push(body)
        state.meeting = {
          ...meeting,
          version: meeting.version + 1,
          at_step: body.at_step,
          items: meeting.items.map((item) =>
            body.mark && item.project_id === body.project_id
              ? {
                  ...item,
                  discussed: body.mark === 'discussed',
                  nothing_to_discuss: body.mark === 'nothing_to_discuss',
                }
              : item,
          ),
        }
        return json(state.meeting)
      }
      if (one[2] === '/notes' && method === 'POST') {
        const body = request.postDataJSON()
        state.notes.push(body)
        const had = meeting.notes.find((note) => note.client_key === body.client_key)
        if (had) return json(had)
        const note = fx.heardNote({
          id: `55555555-0000-4000-8000-${String(meeting.notes.length + 1).padStart(12, '0')}`,
          client_key: body.client_key,
          body: body.body,
          project_id: body.project_id ?? null,
        })
        state.meeting = { ...meeting, notes: [...meeting.notes, note] }
        return json(note)
      }
    }
    if (!WARM_READS.has(`${method} ${path}`)) unknown.add(`${method} ${path}`)
    return json({ title: 'Not found', status: 404, detail: 'Not in this check.', code: null }, 404)
  }
  return { state, answer }
}

/**
 * Sideways scroll; anything past the screen's edge or cut inside its box; and, on touch, every
 * control under 44px tall. What a box of its own clips counts only as far as that box shows it.
 * Words for screen readers only, a step on its way out (inert) and drawings (aria-hidden) aside.
 */
function measure(page, taps) {
  return page.evaluate(
    ({ taps, tap }) => {
      const width = document.documentElement.clientWidth
      const clips = (element) => ['hidden', 'clip'].includes(getComputedStyle(element).overflowX)
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      const cut = []
      const small = []
      for (const element of document.querySelectorAll('#root *')) {
        if (element.closest('.sr-only, [inert], [aria-hidden="true"]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width <= 1 || rect.height <= 1) continue
        let { left, right } = rect
        for (let box = element.parentElement; box; box = box.parentElement) {
          if (!clips(box)) continue
          const shown = box.getBoundingClientRect()
          left = Math.max(left, shown.left)
          right = Math.min(right, shown.right)
        }
        if (right > width + 1 || left < -1) cut.push(`${named(element)} runs past the edge`)
        else if (clips(element) && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'button, input, select, textarea, [role="combobox"], a[data-slot="button"]',
        )
        if (taps && control && rect.height < tap - 0.5) {
          small.push(`${named(element)} is ${String(Math.round(rect.height))}px tall`)
        }
      }
      return { sideways: document.documentElement.scrollWidth > window.innerWidth, cut, small }
    },
    { taps, tap: TAP },
  )
}

async function fits(page, at, taps) {
  const fit = await measure(page, taps)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every button, box and link is ${String(TAP)}px tall or more ${fit.small.slice(0, 4).join('; ')}`,
    )
  }
}

/**
 * The whole page in one picture: a window as tall as the page, then back. Playwright's own
 * full-page picture turns the finger off for the rest of the page (no more `pointer: coarse`, so
 * the touch sizes go), and narrows the window for a moment as it takes it (under 1280px).
 */
async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  const size = page.viewportSize()
  const tall = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, tall) })
  await page.waitForTimeout(200)
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
  await page.setViewportSize(size)
  await page.waitForTimeout(200)
}

async function newPage(browser, size, theme, unknown, more = {}) {
  const touch = size.width < 1024
  const page = await browser.newPage({
    viewport: size,
    colorScheme: theme,
    isMobile: touch,
    hasTouch: touch,
    // The built site has a service worker; the answers here must be the only ones.
    serviceWorkers: 'block',
    ...more,
  })
  if (theme === 'dark') {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  const fake = serverFor(unknown)
  await page.route('**/api/v1/**', fake.answer)
  await page.clock.setFixedTime(NOW)
  return { page, fake }
}

/** The project or step on screen, by its name. */
async function showing(page, name) {
  await page.getByRole('heading', { level: 2, name, exact: true }).waitFor({ timeout: 30_000 })
  // The push settles.
  await page.waitForTimeout(500)
}

async function open(page) {
  await page.goto(`${base}strategy-meeting/meeting`)
  await page.locator('[data-slot="meeting-frame"]').waitFor({ timeout: 60_000 })
  await page.evaluate(() => document.fonts.ready)
  await showing(page, 'Northwind Logistics')
  // The splash (src/pwa/splash/) plays over the page as it opens, for about 2.4s: it goes first.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 })
}

/** The two 36px facts, and each fact within its own place. */
async function checkFacts(page, at) {
  const facts = await page.evaluate(() => {
    const size = (query) => {
      const element = document.querySelector(query)
      return element ? Number.parseFloat(getComputedStyle(element).fontSize) : null
    }
    const cells = [...document.querySelectorAll('[data-slot="meeting-facts"] dd')]
    return {
      name: size('[data-slot="meeting-project-name"]'),
      value: size('[data-slot="meeting-project-value"]'),
      spilt: cells
        .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
        .map((cell) => cell.textContent),
      count: cells.length,
    }
  })
  check(facts.name === 36, `${at}: the project's name is 36px (${String(facts.name)})`)
  check(facts.value === 36, `${at}: its value is 36px (${String(facts.value)})`)
  check(
    facts.count === 4 && facts.spilt.length === 0,
    `${at}: the four facts each fit their place ${facts.spilt.join('; ')}`,
  )
}

async function checkColumns(page, at, wide) {
  const columns = await page.evaluate(() => {
    const box = (query) => document.querySelector(query)?.getBoundingClientRect() ?? null
    return {
      nav: box('nav[aria-label="Agenda"]'),
      main: box('[data-slot="meeting-main"]'),
      aside: box('aside'),
    }
  })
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
  } else {
    check(
      columns.nav === null &&
        columns.aside === null &&
        (await page.getByRole('button', { name: 'Agenda', exact: true }).count()) === 1 &&
        (await page.getByRole('button', { name: 'So far', exact: true }).count()) === 1,
      `${at}: one column, with the agenda and So far behind the top bar`,
    )
  }
}

async function checkTalk(page, at, pinned) {
  const talk = await page.evaluate(() => {
    const bar = document.querySelector('[data-slot="meeting-talk-bar"]')
    const inCard = document.querySelector('[data-slot="meeting-agree"] [data-slot="meeting-talk"]')
    if (!bar) return { bar: null, inCard: Boolean(inCard) }
    window.scrollTo(0, document.documentElement.scrollHeight)
    const rect = bar.getBoundingClientRect()
    const foot = document.querySelector('[data-slot="meeting-foot"]')?.getBoundingClientRect()
    return {
      bar: {
        top: rect.top,
        bottom: rect.bottom,
        filter: getComputedStyle(bar).backdropFilter,
        button: bar.querySelector('[data-slot="meeting-talk"]')?.getBoundingClientRect().height,
      },
      height: window.innerHeight,
      foot: foot?.bottom ?? null,
      inCard: Boolean(inCard),
    }
  })
  if (pinned) {
    check(
      talk.bar !== null && near(talk.bar.bottom, talk.height),
      `${at}: Talk is pinned at the bottom`,
    )
    check(talk.bar?.filter === 'none', `${at}: the Talk bar is solid (${String(talk.bar?.filter)})`)
    check(
      (talk.bar?.button ?? 0) >= 52,
      `${at}: Talk is a large button (${String(Math.round(talk.bar?.button ?? 0))}px)`,
    )
    check(
      talk.foot !== null && talk.bar !== null && talk.foot <= talk.bar.top + 0.5,
      `${at}: the foot ends above the Talk bar (${String(Math.round(talk.foot ?? 0))}px, the bar at ${String(Math.round(talk.bar?.top ?? 0))}px)`,
    )
    check(!talk.inCard, `${at}: Talk isn't in the card too`)
  } else {
    check(talk.bar === null && talk.inCard, `${at}: Talk is in "What did we agree?"`)
  }
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
}

/**
 * Part 6's texts on a project (T6-1, T6-4): the win plan beside the update once the project's box
 * is 48rem wide (its `@3xl`), else under it; the news under the update; nothing in either to tab
 * to. With `none`, the project has neither, and the update's side takes the whole width.
 */
async function checkTexts(page, at, none = false) {
  const shown = await page.evaluate(() => {
    const card = document.querySelector('[data-slot="meeting-project"]')
    const plan = card?.querySelector('[data-slot="meeting-win-plan"]')
    const news = [...(card?.querySelectorAll('section') ?? [])].find(
      (part) => part.querySelector('h3')?.textContent === 'In the news',
    )
    const update = card?.querySelector('[data-slot="meeting-facts"]')?.nextElementSibling
    const side = update?.firstElementChild
    const box = (element) => {
      const rect = element?.getBoundingClientRect()
      return rect
        ? { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
        : null
    }
    const style = card ? getComputedStyle(card) : null
    const inner = card
      ? card.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight)
      : 0
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    return {
      wide: inner >= 48 * rem,
      plan: box(plan),
      side: box(side),
      under: box(update),
      lines: plan ? [...plan.querySelectorAll('dt')].map((term) => term.textContent) : [],
      items: news ? news.querySelectorAll('li').length : 0,
      controls: [plan, news]
        .filter(Boolean)
        .reduce((count, part) => count + part.querySelectorAll('a, button, [tabindex]').length, 0),
      parts: update?.children.length ?? 0,
    }
  })
  if (none) {
    check(
      shown.plan === null && shown.items === 0 && shown.parts === 1,
      `${at}: no win plan and no news, and no gap: the update's side is the only one`,
    )
    check(
      shown.side !== null && shown.under !== null && near(shown.side.right, shown.under.right),
      `${at}: the update's side takes the whole width`,
    )
    return
  }
  check(
    shown.lines.join(', ') === 'Who decides, What to pitch, Main risk',
    `${at}: the win plan's three lines (${shown.lines.join(', ')})`,
  )
  check(shown.items === 2, `${at}: two news items under the update (${String(shown.items)})`)
  check(shown.controls === 0, `${at}: nothing to tab to in the win plan or the news`)
  if (shown.plan && shown.side) {
    if (shown.wide) {
      check(
        near(shown.plan.top, shown.side.top) && shown.side.right <= shown.plan.left,
        `${at}: the win plan sits beside the update`,
      )
    } else {
      check(shown.plan.top >= shown.side.bottom, `${at}: the win plan sits under the update`)
    }
  } else {
    check(false, `${at}: the win plan shows`)
  }
}

async function checkSize(browser, size, theme, unknown) {
  const at = `${String(size.width)}x${String(size.height)} ${theme}`
  const touch = size.width < 1024
  const wide = size.width >= 1280
  const { page, fake } = await newPage(browser, size, theme, unknown)
  await open(page)
  const look = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  check((look ?? 'light') === theme, `${at}: the page is ${theme}`)
  // The meeting says its voice tool: Talk shows.
  await page.locator('[data-slot="meeting-talk"]').first().waitFor({ timeout: 15_000 })

  const glass = await page
    .locator('[data-slot="meeting-bar"]')
    .evaluate((element) => getComputedStyle(element).backdropFilter)
  check(glass.includes('blur'), `${at}: the top bar is on the bar's glass (${glass})`)
  await checkFacts(page, at)
  await checkColumns(page, at, wide)
  await checkTalk(page, at, touch)
  await checkTexts(page, `${at}, Northwind`)
  await fits(page, `${at}, Northwind`, touch)
  await shot(page, `meeting-${String(size.width)}-${theme}-1-project`)

  // On to the next project: → on a laptop, a tap on Next on touch.
  if (touch) await page.getByRole('button', { name: 'Next: Contoso Freight' }).tap()
  else await page.keyboard.press('ArrowRight')
  await showing(page, 'Contoso Freight')
  const northwind = fx.itemAt(1).project_id
  await page.waitForTimeout(300)
  check(
    fake.state.steps.some(
      (body) => body.at_step === 2 && body.mark === 'discussed' && body.project_id === northwind,
    ),
    `${at}: Next marks Northwind discussed`,
  )
  if (wide) {
    const current = await page
      .locator('nav[aria-label="Agenda"] [aria-current="step"]')
      .textContent()
    check(
      current?.includes('Contoso Freight') === true,
      `${at}: the agenda follows (${String(current)})`,
    )
  }
  await checkFacts(page, `${at}, Contoso Freight`)
  await checkTexts(page, `${at}, Contoso Freight`, true)
  await fits(page, `${at}, Contoso Freight`, touch)

  // Back to the start: "Last meeting's actions".
  if (wide) {
    await page
      .locator('nav[aria-label="Agenda"]')
      .getByRole('button', { name: /^Last meeting's actions/ })
      .click()
  } else {
    for (const name of ['Northwind Logistics', "Last meeting's actions"]) {
      await page.getByRole('button', { name: 'Previous' }).tap()
      await showing(page, name)
    }
  }
  await showing(page, "Last meeting's actions")
  await fits(page, `${at}, Last meeting's actions`, touch)
  await shot(page, `meeting-${String(size.width)}-${theme}-2-last-actions`)

  // Esc asks first, and Stay stays.
  await page.keyboard.press('Escape')
  const ask = page.getByRole('alertdialog', { name: 'Leave the meeting screen?' })
  await ask.waitFor()
  await ask.getByRole('button', { name: 'Stay' }).click()
  await ask.waitFor({ state: 'hidden' })
  check(
    page.url().endsWith('/strategy-meeting/meeting'),
    `${at}: Esc asks before leaving, and Stay stays`,
  )
  await page.close()
}

/** The network drops while a note is typed, and comes back: the note goes, once. */
async function checkOffline(browser, unknown) {
  const at = '1366x768 light, the network drops'
  const { page, fake } = await newPage(browser, SIZES[3], 'light', unknown)
  await open(page)
  fake.state.down = true
  await page.context().setOffline(true)
  const box = page.getByRole('textbox', { name: 'Type what was agreed' })
  await box.fill(NOTE)
  await box.press('Enter')
  await page.getByText("Saved here. It will send when you're back online.").waitFor()
  const kept = await page.evaluate(() => JSON.stringify({ ...window.localStorage }))
  check(kept.includes(NOTE), `${at}: the note is saved in the browser`)
  check(fake.state.notes.length === 0, `${at}: nothing reached the server`)
  await fits(page, at, false)
  await shot(page, 'meeting-1366-light-3-offline')

  fake.state.down = false
  await page.context().setOffline(false)
  await page.getByText('AI heard:').waitFor({ timeout: 20_000 })
  check(
    fake.state.notes.length === 1 && fake.state.notes[0].body === NOTE,
    `${at}: back online, the note is sent once (${String(fake.state.notes.length)})`,
  )
  await page.waitForTimeout(300)
  const left = await page.evaluate(() => JSON.stringify({ ...window.localStorage }))
  check(!left.includes(NOTE), `${at}: once sent, the browser lets it go`)
  await page.close()
}

/** With reduced motion the next project is there at once: one step, with nothing sliding. */
async function checkStill(browser, unknown) {
  const at = '1366x768 light, reduced motion'
  const { page } = await newPage(browser, SIZES[3], 'light', unknown, { reducedMotion: 'reduce' })
  await open(page)
  await page.keyboard.press('ArrowRight')
  await page.getByRole('heading', { level: 2, name: 'Contoso Freight', exact: true }).waitFor()
  const steps = await page.evaluate(() =>
    [...document.querySelectorAll('[data-slot="meeting-step"]')].map((step) => {
      const style = getComputedStyle(step)
      return { transform: style.transform, opacity: style.opacity }
    }),
  )
  check(
    steps.length === 1 && steps[0].transform === 'none' && steps[0].opacity === '1',
    `${at}: the next project is there at once (${JSON.stringify(steps)})`,
  )
  await page.close()
}

/** A teammate with the Join tick alone: the screen is the chair's, with the way back. */
async function checkTeammate(browser, unknown) {
  for (const size of [SIZES[0], SIZES[3]]) {
    const at = `${String(size.width)}px light, a teammate with the Join tick`
    const { page } = await newPage(browser, size, 'light', unknown)
    const asked = []
    // The meeting's own read and its start: a teammate's screen asks for neither.
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      const meetings = '/api/v1/strategy-meeting/meetings'
      if (path === `${meetings}/current` || (request.method() === 'POST' && path === meetings)) {
        asked.push(`${request.method()} ${path}`)
      }
    })
    // Asked after the fake server's own answers, so this one answers first.
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: { ...ME, user: { ...ME.user, features: ['strategy_meeting.join'] } },
      }),
    )
    await page.goto(`${base}strategy-meeting/meeting`)
    const heading = page.getByRole('heading', {
      level: 1,
      name: 'Only the person running the meeting opens this screen.',
    })
    await heading.waitFor({ timeout: 60_000 })
    // The splash (src/pwa/splash/) plays over the page as it opens, for about 2.4s: it goes first.
    await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 })
    const back = page.getByRole('link', { name: 'Key projects' })
    const href = await back.getAttribute('href')
    check(
      href === '/strategy-meeting' &&
        (await page.getByText(/have access/).count()) === 0 &&
        asked.length === 0,
      `${at}: says only the person running the meeting opens it, with Key projects (${String(href)}), and asks for no meeting (${asked.join(', ') || 'none'})`,
    )
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    check(!wide, `${at}: nothing scrolls sideways`)
    await shot(page, `meeting-${String(size.width)}-light-teammate`)
    await page.close()
  }
}

const unknown = new Set()
const browser = await chromium.launch()
try {
  for (const theme of THEMES) {
    for (const size of SIZES) await checkSize(browser, size, theme, unknown)
  }
  await checkOffline(browser, unknown)
  await checkStill(browser, unknown)
  await checkTeammate(browser, unknown)
} finally {
  await browser.close()
  await server.close()
  await source.close()
}

check(unknown.size === 0, `the page asked for nothing else ${[...unknown].join(', ')}`)

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
