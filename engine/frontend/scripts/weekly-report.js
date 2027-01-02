/**
 * PLAN-V35 T5-2's browser check: the weekly report's page, by keyboard, from draft to sent.
 *
 *   node scripts/weekly-report.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/weekly-report.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * from the tests' reports, `src/apps/assistant/weekly/fixtures.ts`), in the tests' week (Monday 7
 * to Sunday 13 December 2026, Melbourne time), opens /assistant/weekly-report in Chromium, and
 * checks, at 1440 by 900, 1280 by 800 and on a phone (390 by 844), in light and in dark:
 *
 * 1. no report yet: the page says so, with "Draft it now";
 * 2. by keyboard only: Enter on "Draft it now" starts one draft, AI's work shows with its two
 *    steps and that you can leave, and the focus is on the report's title; the draft arrives with
 *    code's four numbers and AI's three answers; Tab goes to the first answer; typing saves it (one
 *    save, with the words typed); Tab reaches "Send my report"; Enter asks first, with the focus on
 *    "Keep editing"; Tab and Enter send it once; the report is then read-only, says when it was
 *    sent, and the focus is on its title;
 * 3. at each step nothing scrolls sideways and nothing is cut off, and on a phone every button and
 *    box is at least 44px each way;
 * 4. the other states: a draft that failed (code's numbers stay, with "Draft it again"), AI
 *    switched off (no Draft button), a past week (read-only), and not on the list;
 * 5. on a laptop the report and "Your weeks" sit side by side; on a phone the weeks are under it,
 *    and the Assistant's five tabs fit the width with no name cut;
 * 6. a report AI fills in during the week (PLAN-V41 T3-6), on the Wednesday evening, also at 768 by
 *    1024 and 360 by 780: "AI added 2 lines today.", a changed box with its line waiting beside it,
 *    Enter on Add puts it in and saves it with the words the page showed, "Draft it now" keeps the
 *    words in view while AI writes, Send asks once that the week isn't over, a send AI wrote after
 *    is refused and shows the new line, and the page opens on last week's while that one isn't sent.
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
const SIZES = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, phone: false },
  { name: '1280x800', viewport: { width: 1280, height: 800 }, phone: false },
  { name: 'phone', viewport: { width: 390, height: 844 }, phone: true },
]
/** The two widths more that a report filled in during the week is looked at in. */
const MORE_SIZES = [
  { name: '768x1024', viewport: { width: 768, height: 1024 }, phone: true },
  { name: '360x780', viewport: { width: 360, height: 780 }, phone: true },
]
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
/** A Friday afternoon in the tests' week, Melbourne time. */
const NOW = new Date('2026-12-11T14:00:00+11:00')
/** The Wednesday evening before it: an hour after AI added the day, and two days before it's due. */
const WEDNESDAY = new Date('2026-12-09T18:00:00+11:00')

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
  server: { host: '127.0.0.1', port: 5307, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5307/'
const fx = await server.ssrLoadModule('/src/apps/assistant/weekly/fixtures.ts')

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
    features: ['companies.companies', 'companies.call_logs', 'companies.meetings'],
  },
  session: null,
  platform_admin_name: 'Al Sample',
  first_sign_in: false,
}

const EARLIER = '2026-11-16'
const LAST = fx.LAST_WEEK
const LIST = '/companies/weekly-reports'

/**
 * A fake server for one page. It remembers a draft, a save and a send, as the real one does, and
 * counts each write. A draft is `drafting` for two reads, then ready with AI's answers. A send that
 * AI wrote after (`ai_at`), or whose words were saved after (`edited_at`), is refused, as the real
 * one refuses it.
 */
function serverFor(start, now = NOW) {
  const state = { list: start, reads: 0, drafts: 0, saves: [], sends: 0, sendBodies: [] }
  const put = (report) => {
    const had = state.list.reports.some((one) => one.id === report.id)
    const reports = had
      ? state.list.reports.map((one) => (one.id === report.id ? report : one))
      : [report, ...state.list.reports]
    state.list = { ...state.list, reports, total: had ? state.list.total : state.list.total + 1 }
    return report
  }
  const answer = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/me') return json(ME)
    if (path === '/running') {
      const items = state.list.reports
        .filter((one) => one.status === 'drafting')
        .map((one) => ({
          kind: 'weekly_report',
          id: one.id,
          subject: 'the week of 7 December',
          stage: one.stage,
          steps: 2,
          status: 'running',
          started_at: now.toISOString(),
          finished_at: null,
          error: null,
          link: '/assistant/weekly-report',
        }))
      return json({
        yours: items.map((item) => ({ ...item, can_stop: false })),
        running: items.length,
        shared: [],
        shared_running: 0,
        everyone: null,
        everyone_running: 0,
      })
    }
    if (path === LIST) {
      return json({ ...state.list, opens_on: fx.opensOn(state.list.reports) })
    }
    if (path === `${LIST}/numbers`) {
      // Against the week before (PLAN-V41 T3-2), up to this morning.
      const week = fx.weekNumbersNow({ week_start: url.searchParams.get('week_start') })
      const until = `${now.toISOString().slice(0, 10)}T19:04:00Z`
      const before = new Date(Date.parse(until) - 24 * 60 * 60_000).toISOString()
      return json({ ...week, change: week.change ? { ...week.change, until: before } : null })
    }
    if (path === `${LIST}/draft` && method === 'POST') {
      state.drafts += 1
      state.reads = 0
      const week = request.postDataJSON()?.week_start ?? fx.THIS_WEEK
      // AI's daily lines, and what the person wrote, stay in the report while AI writes.
      const before = state.list.reports.find((one) => one.week_start === week)
      const over = before
        ? { id: before.id, answers: before.answers, edited_at: before.edited_at }
        : {}
      return json(put(fx.draftingReport({ week_start: week, ...over })), 202)
    }
    const one = /^\/companies\/weekly-reports\/([^/]+)(\/send)?$/.exec(path)
    const found = one ? state.list.reports.find((report) => report.id === one[1]) : undefined
    if (one && found) {
      if (one[2] && method === 'POST') {
        const body = request.postDataJSON()
        state.sendBodies.push(body)
        if (body.ai_at !== found.ai_at) {
          return json(
            {
              title: 'AI added to your report',
              status: 409,
              detail:
                'It wrote in your report after you opened this page, so nothing was sent. Check it, then send it.',
              code: 'weekly_report_ai_added',
              request_id: 'W6',
            },
            409,
          )
        }
        if ((found.edited_at ?? '') > (body.edited_at ?? '')) {
          return json(
            {
              title: 'Your report was changed',
              status: 409,
              detail:
                'Its words were changed in another tab or on another device, so nothing was sent. Check it, then send it.',
              code: 'weekly_report_changed',
              request_id: 'W7',
            },
            409,
          )
        }
        state.sends += 1
        return json(
          put({
            ...found,
            status: 'sent',
            can_edit: false,
            can_send: false,
            can_draft: false,
            sent_at: new Date(now.getTime() + 14 * 60_000).toISOString(),
            added_today: 0,
            answers: found.answers.map((answer) => ({ ...answer, waiting: [] })),
          }),
        )
      }
      if (method === 'PATCH') {
        const body = request.postDataJSON()
        state.saves.push(body)
        return json(
          put({
            ...found,
            edited_at: now.toISOString(),
            answers: found.answers.map((answer) => {
              const edit = body.answers.find((item) => item.key === answer.key)
              if (!edit) return answer
              const text = edit.text.trim()
              const waiting = answer.waiting.filter((line) => !text.includes(line))
              return { ...answer, text, waiting }
            }),
          }),
        )
      }
      if (method === 'GET') {
        if (found.status !== 'drafting') return json(found)
        state.reads += 1
        // Two reads as it is written, then the draft: code's numbers and AI's three answers.
        const { id, week_start, edited_at } = found
        return json(state.reads < 3 ? found : put(fx.report({ id, week_start, edited_at })))
      }
    }
    return json(
      {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: null,
        request_id: 'W5',
      },
      404,
    )
  }
  return { state, answer, put }
}

/**
 * What scrolls sideways or is cut off, inside `root`, and every control under 44px each way
 * (counted only where `taps` is asked for: a phone).
 */
function measure(page, root, taps) {
  return page.evaluate(
    ({ root, taps, tap }) => {
      const box = document.querySelector(root)
      const width = document.documentElement.clientWidth
      const cut = []
      const small = []
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      for (const element of box ? box.querySelectorAll('*') : []) {
        if (element.closest('.sr-only, [inert], [aria-hidden=true]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        const style = getComputedStyle(element)
        const clips = ['hidden', 'clip'].includes(style.overflowX)
        if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'button, input, select, textarea, [role=switch], a[data-slot=button], nav a',
        )
        if (taps && control && (rect.height < tap - 0.5 || rect.width < tap - 0.5)) {
          small.push(`${named(element)} is ${Math.round(rect.width)}x${Math.round(rect.height)}`)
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

async function fits(page, at, taps, root = '#page') {
  const fit = await measure(page, root, taps)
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

/** A screenshot: of the window, or of the whole page in a window as tall as it is. */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  const path = join(SHOTS, `${name}.png`)
  const size = page.viewportSize()
  if (whole) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
    await page.waitForTimeout(700)
  }
  await page.screenshot({ path })
  if (whole) await page.setViewportSize(size)
}

/** The name of what has the focus: its label, or its words. */
function focused(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return ''
    const labelled = element.getAttribute('aria-labelledby')
    const label = labelled ? document.getElementById(labelled)?.textContent : null
    const forId = element.id ? document.querySelector(`label[for="${element.id}"]`) : null
    return (
      element.getAttribute('aria-label') ??
      label ??
      forId?.textContent ??
      element.textContent ??
      ''
    )
      .trim()
      .replace(/\s+/g, ' ')
  })
}

async function newPage(browser, size, dark, start, now = NOW) {
  const page = await browser.newPage({
    viewport: size.viewport,
    colorScheme: dark ? 'dark' : 'light',
    isMobile: size.phone,
    hasTouch: size.phone,
  })
  if (dark) {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  const fake = serverFor(start, now)
  await page.route('**/api/v1/**', fake.answer)
  await page.clock.setFixedTime(now)
  return { page, state: fake.state, put: fake.put }
}

async function open(page, search = '') {
  await page.goto(`${base}assistant/weekly-report${search}`)
  await page.getByRole('heading', { level: 1, name: 'Weekly report' }).waitFor({ timeout: 30_000 })
  // The splash plays over the page as the website opens, then lifts away.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
}

/** Draft, edit and send, by keyboard only. */
async function flow(browser, size, dark) {
  const at = `${size.name}${dark ? ', dark' : ''}`
  const look = dark ? 'dark' : 'light'
  const { page, state } = await newPage(browser, size, dark, fx.weeks({ reports: [] }))
  await open(page)
  await page.getByText('No report for this week yet.').waitFor()
  await page.waitForTimeout(400)
  const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  check(theme === look, `${at}: the page is ${look}`)
  await fits(page, `${at}, no report yet`, size.phone)
  await shot(page, `weekly-${size.name}-${look}-1-none`)

  // Draft it now, by keyboard.
  const draft = page.getByRole('button', { name: 'Draft it now' })
  await draft.focus()
  await page.keyboard.press('Enter')
  await page
    .getByText('Writing your weekly report for the week of 7 December', { exact: true })
    .waitFor()
  check(state.drafts === 1, `${at}: Enter on Draft it now starts one draft`)
  check(
    (await focused(page)) === 'This week, 7 Dec to 13 Dec',
    `${at}: while AI writes, the focus is on the report's title (${await focused(page)})`,
  )
  check(await page.getByText('Counting your week').isVisible(), `${at}: the first step shows`)
  check(await page.getByText('Writing the draft').isVisible(), `${at}: the second step shows`)
  await page.getByText("You can leave this page. We'll tell you when it's done.").waitFor()
  check(
    (await page.getByRole('textbox').count()) === 0,
    `${at}: nothing to type into while AI writes`,
  )
  check(
    await page.getByText('Calls', { exact: true }).isVisible(),
    `${at}: code's numbers show at once`,
  )
  await fits(page, `${at}, AI writing`, size.phone)
  await shot(page, `weekly-${size.name}-${look}-2-drafting`)

  // The draft arrives.
  const wins = page.getByRole('textbox', { name: fx.QUESTIONS.wins })
  await wins.waitFor({ timeout: 20_000 })
  check(
    (await wins.inputValue()) === fx.AI_LINES.wins.join('\n'),
    `${at}: AI's draft is in the first answer`,
  )
  check(
    (await page.getByText('Written by AI', { exact: true }).count()) === 3,
    `${at}: each of the three answers says AI wrote it`,
  )
  check(
    await page.getByText('Written by AI. Check it before you send it.').isVisible(),
    `${at}: the page says to check it before sending`,
  )
  await page.waitForTimeout(300)
  await fits(page, `${at}, the draft`, size.phone)
  await shot(page, `weekly-${size.name}-${look}-3-draft`)

  // Edit by keyboard: Tab from the title lands in the first answer.
  await page.keyboard.press('Tab')
  check(
    (await focused(page)) === fx.QUESTIONS.wins,
    `${at}: Tab from the title goes to the first answer (${await focused(page)})`,
  )
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Two first meetings booked with Northwind.')
  await page.keyboard.press('Tab')
  await page.getByText('Saved.').waitFor()
  check(
    state.saves.length === 1 &&
      JSON.stringify(state.saves[0]) ===
        JSON.stringify({
          answers: [
            {
              key: 'wins',
              text: 'Two first meetings booked with Northwind.',
              based_on: fx.AI_LINES.wins.join('\n'),
            },
          ],
        }),
    `${at}: leaving the box saves that answer once, with the words typed and the ones it showed`,
  )
  check(
    await page.getByText('Edited by you').isVisible(),
    `${at}: the changed answer says "Edited by you"`,
  )
  check((await focused(page)) === fx.QUESTIONS.help, `${at}: Tab goes on to the second answer`)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  check(
    (await focused(page)) === 'Send my report',
    `${at}: Tab reaches Send my report (${await focused(page)})`,
  )

  // Send: a real question first, with the safe choice focused.
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('alertdialog', { name: 'Send your report for 7 Dec to 13 Dec?' })
  await dialog.waitFor()
  await page.waitForTimeout(350)
  check(state.sends === 0, `${at}: opening the question sends nothing`)
  check(
    (await focused(page)) === 'Keep editing',
    `${at}: the question opens on Keep editing (${await focused(page)})`,
  )
  await fits(page, `${at}, the question`, size.phone, '[data-slot=alert-dialog-content]')
  await shot(page, `weekly-${size.name}-${look}-4-question`, false)
  await page.keyboard.press('Tab')
  check((await focused(page)) === 'Send my report', `${at}: Tab goes to Send my report`)
  await page.keyboard.press('Enter')
  // A second Enter, as a double press, and a third while the question closes: nothing more is sent.
  await page.keyboard.press('Enter').catch(() => undefined)
  await page
    .locator('[data-slot=alert-dialog-content][data-state=closed]')
    .waitFor({ timeout: 5_000 })
    .catch(() => undefined)
  await page.keyboard.press('Enter').catch(() => undefined)
  await page.getByText(/^Sent 11 Dec 2026, 2:14 pm\./).waitFor()
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForTimeout(400)
  check(state.sends === 1, `${at}: the report is sent once (${state.sends.toString()})`)
  check((await page.getByRole('textbox').count()) === 0, `${at}: a sent report has no boxes`)
  check(
    (await page.getByRole('button', { name: 'Send my report' }).count()) === 0,
    `${at}: a sent report has no Send button`,
  )
  check(
    await page.getByText('Two first meetings booked with Northwind.').isVisible(),
    `${at}: the sent report shows the words that were typed`,
  )
  check(
    (await focused(page)) === 'This week, 7 Dec to 13 Dec',
    `${at}: after sending, the focus is on the report's title (${await focused(page)})`,
  )
  const row = page.getByRole('navigation', { name: 'Your weeks' }).getByRole('link', {
    name: /This week/,
  })
  check(/Sent 11 Dec/.test(await row.innerText()), `${at}: the week's row says it is sent`)
  await fits(page, `${at}, sent`, size.phone)
  await shot(page, `weekly-${size.name}-${look}-5-sent`)

  // Where the weeks sit: beside the report on a laptop, under it on a phone.
  const card = await page.locator('[data-slot=weekly-report]').boundingBox()
  const weeks = await page.locator('[data-slot=weekly-weeks]').boundingBox()
  if (card && weeks) {
    check(
      size.phone ? weeks.y >= card.y + card.height : weeks.x >= card.x + card.width,
      `${at}: Your weeks is ${size.phone ? 'under' : 'beside'} the report`,
    )
  } else check(false, `${at}: the report and Your weeks are both there`)

  if (size.phone) {
    const tabs = page.getByRole('navigation', { name: 'Assistant' }).getByRole('link')
    const names = await tabs.allInnerTexts()
    check(
      JSON.stringify(names) ===
        JSON.stringify(['Today', 'Tasks', 'Meetings', 'Call logs', 'Weekly report']),
      `${at}: the five tabs, in order (${names.join(', ')})`,
    )
    const scrolls = await page
      .getByRole('navigation', { name: 'Assistant' })
      .evaluate((nav) => nav.scrollWidth > nav.clientWidth + 1)
    check(!scrolls, `${at}: the five tabs fit the width without scrolling`)
  }
  await page.close()
}

/** The other states, each opened and measured. */
async function states(browser, size) {
  const at = size.name
  const past = fx.sentReport({ week_start: EARLIER, sent_at: '2026-11-20T03:00:00Z' })
  const cases = [
    {
      name: 'failed',
      start: fx.weeks({ reports: [fx.failedReport(), past] }),
      ready: (page) => page.getByRole('button', { name: 'Draft it again' }).waitFor(),
      then: async (page) => {
        check(
          await page.getByText('Calls', { exact: true }).isVisible(),
          `${at}, a failed draft: code's numbers stay`,
        )
        check(
          (await page.getByRole('textbox').count()) === 3,
          `${at}, a failed draft: the person can still write the answers`,
        )
      },
    },
    {
      name: 'ai-off',
      start: fx.weeks({ reports: [fx.aiOffReport()] }),
      ready: (page) => page.getByText(/^AI drafting is switched off/).waitFor(),
      then: async (page) => {
        check(
          (await page.getByRole('button', { name: /Draft it/ }).count()) === 0,
          `${at}, AI off: no Draft button`,
        )
        check(
          await page.getByRole('button', { name: 'Send my report' }).isDisabled(),
          `${at}, AI off: Send waits for an answer`,
        )
      },
    },
    {
      name: 'past-week',
      search: `?week=${EARLIER}`,
      start: fx.weeks({ reports: [fx.report(), past] }),
      ready: (page) => page.getByRole('heading', { name: 'Week of 16 Nov to 22 Nov' }).waitFor(),
      then: async (page) => {
        check((await page.getByRole('textbox').count()) === 0, `${at}, a past week: read-only`)
      },
    },
    {
      name: 'not-on-list',
      start: fx.notOnList(),
      ready: (page) =>
        page.getByRole('heading', { name: "Weekly reports aren't set up for you" }).waitFor(),
      then: async (page) => {
        check(
          (await page.getByRole('button', { name: /Draft it|Send my report/ }).count()) === 0,
          `${at}, not on the list: nothing to draft or send`,
        )
      },
    },
  ]
  for (const one of cases) {
    const { page } = await newPage(browser, size, false, one.start)
    await open(page, one.search ?? '')
    await one.ready(page)
    await page.waitForTimeout(400)
    await one.then(page)
    await fits(page, `${at}, ${one.name}`, size.phone)
    await shot(page, `weekly-${size.name}-light-${one.name}`)
    await page.close()
  }
}

/** A week that fills itself in (PLAN-V41 T3-6), on the Wednesday evening. */
async function midweek(browser, size, dark) {
  const look = dark ? 'dark' : 'light'
  const at = `${size.name}, ${look}, a Wednesday`
  const file = (step) => `weekly-${size.name}-${look}-midweek-${step}`
  const own = 'A price for the Perth floor.'
  const line = fx.LATER_LINES.help
  const last = fx.sentReport({ week_start: LAST, sent_at: '2026-12-04T03:00:00Z' })
  const start = fx.weeks({ reports: [fx.dailyReport(), last] })
  const { page, state, put } = await newPage(browser, size, dark, start, WEDNESDAY)
  await open(page)
  const help = page.getByRole('textbox', { name: fx.QUESTIONS.help })
  await help.waitFor()
  await page.waitForTimeout(400)
  check(
    (await page.getByText('AI added 2 lines today.', { exact: true }).count()) === 1,
    `${at}: it says what AI added today`,
  )
  check(
    (await page.locator('[data-slot=field-label] + [data-slot=ai-made]').count()) >= 2,
    `${at}: the two boxes AI filled in carry its mark`,
  )
  const waiting = page.locator('[data-slot=weekly-waiting]')
  check((await waiting.count()) === 1, `${at}: one box has a line waiting beside it`)
  check((await help.inputValue()) === own, `${at}: the person's own words are as they wrote them`)
  const box = await help.boundingBox()
  const beside = await waiting.boundingBox()
  check(
    box && beside && beside.y >= box.y + box.height && beside.y - box.y - box.height < 16,
    `${at}: the line is right under its box`,
  )
  await fits(page, `${at}`, size.phone)
  await shot(page, file('1-filled'))

  // Add, by keyboard. The focus goes on to the answer, and the line is saved with the words.
  const add = waiting.getByRole('button')
  await add.focus()
  await page.keyboard.press('Enter')
  await page.getByText('Saved.').waitFor()
  check((await help.inputValue()) === `${own}\n${line}`, `${at}: Add puts it under the words`)
  check((await waiting.count()) === 0, `${at}: nothing waits beside the box any more`)
  check(
    JSON.stringify(state.saves) ===
      JSON.stringify([{ answers: [{ key: 'help', text: `${own}\n${line}`, based_on: own }] }]),
    `${at}: Add saves the box once`,
  )
  check(
    (await focused(page)) === fx.QUESTIONS.help,
    `${at}: after Add, the focus is on the answer (${await focused(page)})`,
  )
  await fits(page, `${at}, after Add`, size.phone)
  await shot(page, file('2-added'))

  // AI writes once more, after this page was read: the send is refused, and the line shows.
  const fresh = 'Northwind signed.'
  const found = state.list.reports.find((one) => one.week_start === fx.THIS_WEEK)
  put({
    ...found,
    ai_at: '2026-12-09T07:10:00Z',
    added_today: 3,
    answers: found.answers.map((one) =>
      one.key === 'wins'
        ? { ...one, text: `${one.text}\n${fresh}`, ai_lines: [...one.ai_lines, fresh] }
        : one,
    ),
  })
  const send = page.getByRole('button', { name: 'Send my report' })
  await send.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('alertdialog', { name: "The week isn't over. Send it now?" })
  await dialog.waitFor()
  await page.waitForTimeout(350)
  check((await focused(page)) === 'Keep editing', `${at}: the question opens on Keep editing`)
  await fits(page, `${at}, the question`, size.phone, '[data-slot=alert-dialog-content]')
  await shot(page, file('3-question'), false)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.getByText('AI added to your report').first().waitFor()
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForTimeout(400)
  check(state.sends === 0, `${at}: a send AI wrote after sends nothing`)
  const wins = page.getByRole('textbox', { name: fx.QUESTIONS.wins })
  check((await wins.inputValue()).endsWith(fresh), `${at}: the page shows AI's new line`)
  check((await focused(page)) === 'Send my report', `${at}: the focus is back on Send my report`)
  await shot(page, file('4-refused'), false)

  // Once it has been seen, it goes: one question, one send.
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  await page.waitForTimeout(350)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.getByText(/^Sent 9 Dec 2026, 6:14 pm\./).waitFor()
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForTimeout(400)
  check(state.sends === 1, `${at}: then it is sent once`)
  check(
    JSON.stringify(state.sendBodies.map((body) => body.ai_at)) ===
      JSON.stringify(['2026-12-09T06:00:20Z', '2026-12-09T07:10:00Z']),
    `${at}: each send says when AI had last written in what was on screen`,
  )
  check(
    (await page.locator('[data-slot=weekly-added]').count()) === 0,
    `${at}: a sent report says nothing of today's lines`,
  )
  await page.close()

  // "Draft it now" on a week of daily lines: the words stay in view while AI writes.
  const again = await newPage(
    browser,
    size,
    dark,
    fx.weeks({ reports: [fx.dailyReport()] }),
    WEDNESDAY,
  )
  await open(again.page)
  const draft = again.page.getByRole('button', { name: 'Draft it now' })
  await draft.waitFor()
  await draft.focus()
  await again.page.keyboard.press('Enter')
  await again.page
    .getByText('Writing your weekly report for the week of 7 December', { exact: true })
    .waitFor()
  check(again.state.drafts === 1, `${at}: Draft it now starts one draft`)
  check(
    await again.page.getByText(own, { exact: true }).isVisible(),
    `${at}: what is in the boxes stays in view while AI writes`,
  )
  check(
    (await focused(again.page)) === 'This week, 7 Dec to 13 Dec',
    `${at}: while AI writes, the focus is on the report's title`,
  )
  await fits(again.page, `${at}, AI writing`, size.phone)
  await shot(again.page, file('5-drafting'))
  await again.page.close()

  // Last week's report isn't sent: the page opens on it, with this week's filling in meanwhile.
  const both = await newPage(
    browser,
    size,
    dark,
    fx.weeks({ reports: [fx.dailyReport(), fx.report({ week_start: LAST })] }),
    WEDNESDAY,
  )
  await open(both.page)
  await both.page.getByRole('heading', { level: 2 }).first().waitFor()
  check(
    await both.page
      .getByRole('heading', { level: 2, name: 'Last week, 30 Nov to 6 Dec' })
      .isVisible(),
    `${at}: the page opens on last week's while it isn't sent`,
  )
  await both.page.close()
}

const browser = await chromium.launch()
try {
  for (const size of SIZES) {
    await flow(browser, size, false)
    await flow(browser, size, true)
    await states(browser, size)
  }
  for (const size of [...SIZES, ...MORE_SIZES]) {
    await midweek(browser, size, false)
    await midweek(browser, size, true)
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
