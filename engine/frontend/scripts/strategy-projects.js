/**
 * Key projects in a browser (PLAN-V38 T2-2, T2-3 and T2-5's foot, and Part 6's texts in a panel;
 * PLAN-V40 Part 6, "Key projects, quicker to work").
 *
 *   node scripts/strategy-projects.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/strategy-projects.js   # and a screenshot of each size and theme
 *   ONLY="Part 6" node scripts/strategy-projects.js        # only the parts whose name has these words
 *
 * It builds the website as people get it (into the system's temporary folder, so `dist` is left
 * alone), serves it on a free port and opens `/strategy-meeting` in Chromium: speed is measured on
 * the built site, as the `speed-check` skill says. There is no backend: every API call is answered
 * here with the tests' made-up list (`src/apps/strategy-meeting/projects/fixtures.ts`), and the
 * server's `/api` proxy points at a closed port. It checks:
 *
 * 1. **Every size, light and dark** (390, 768, 1024, 1280, 1440 and 1920px): nothing scrolls
 *    sideways and nothing is cut off, on the grid and with a project's panel open; the three tiles
 *    in one row once each has room, else two across with Now the whole width; the projects as
 *    cards on a phone (with the strategy date when its mark is about it), two lines on a tablet
 *    and at 1024px, seven columns from 1280px; the panel beside the list (576px) from a tablet
 *    up, and from the bottom on a phone, and Esc gives the focus back to its row; on a phone and
 *    a tablet, every control 44px tall or more.
 * 2. **By keyboard alone, on a laptop:** the folded section opens; "Show only these", the group
 *    tabs with the arrow keys and "Show all"; Enter opens a row's panel; Edit and Esc, which leaves
 *    the form and keeps the panel; Esc closes the panel and the focus goes back to the row; Meeting
 *    settings, Add to Key projects and (on an empty list) Set up Key projects open with Enter, go
 *    through with Tab, and give the focus back with Esc.
 * 3. **60 projects without lag:** every one is drawn, and a filter, a fold, a tab and each key in
 *    the search answer within 200ms (DESIGN.md "Speed", read with the browser's own Event Timing).
 *    Each click is timed three times and the middle one counts, as other jobs share this laptop.
 * 4. **A Join tick alone** gets no Meeting settings, no Start meeting, no Add and no Edit on
 *    someone else's project; **Export to Excel** downloads the server's Excel file, under its
 *    `.xlsx` name.
 * 5. **Part 6 (T6-3 and T6-6), at 390, 1280 and 1440px, light and dark:** the monthly check is a
 *    fourth tile (four in one row from a 768px box, else under the others, the whole width); the
 *    likely range sits inside This quarter, and its "Why?" note opens on the screen and gives the
 *    focus back with Esc; "Keep the list right" comes up from the bottom on a phone and is a 672px
 *    dialog on a laptop, with nothing cut off before or after an add, every control 44px on a
 *    phone, and the focus back on Review. **By keyboard:** "Why?", a project at risk's panel and
 *    back; Review, the first suggestion's button, Enter to add, Enter on Undo, Esc to Review. **A
 *    Viewer** with the Run tick reads the check, with no button that changes the list.
 * 6. **Part 6's texts (T6-1, T6-2 and T6-4), at 390 and 1440px, light and dark:** the row's "In the
 *    news" mark and the panel's "In the news" part, with the same icon; the Win plan tab's three
 *    lines and questions; "No Research report yet" with Research's button; the handover note and
 *    its Edit; nothing cut off and, on a phone, every control 44px tall or more; opening a panel
 *    asks nothing of AI. **By keyboard:** a row, the Win plan tab by the arrow keys, Edit the
 *    handover note, its first part, Save (sent once, with its version) and back to Edit; Edit
 *    again and Esc, which keeps the panel; Esc, and the focus is back on the row.
 * 7. **Set up Key projects with a long list (20 Dec 2026), at 390, 1280 and 1440px, light and
 *    dark:** three value bands, the first open; the buttons in view as it opens, while every band
 *    is open and the list scrolls under them, and at its end with nothing under them; a band's own
 *    tick changes the count at the foot; nothing cut off, and on a phone every control 44px tall
 *    (a tick box's own 16px square grows to 44px on touch, so it isn't measured).
 * 8. **Quicker to work (PLAN-V40 Part 6), at 1440, 1280, 768, 390 and 360px, light and dark:**
 *    Export to Excel right after Sync with HubSpot, and Add to Key projects beside the search, over
 *    the sections; each card's one button by its first reason, and no button inside a button; "Set
 *    a new date" and "Add a next action" open a form that fits its card; the panel's four tabs on
 *    one row with their counts, Previous and Next with the project's place, and "Take it off the
 *    list" beside Edit; the Actions and Meetings tabs, kept in the address; nothing scrolls
 *    sideways or is cut off, and on touch every control is 44px tall or more.
 * 9. **Quicker to work, by doing it, at 1440 and 390px:** a card's save holds 5 seconds in a
 *    message with Undo, after a check that carries the value and writes nothing; Undo with the
 *    mouse sends nothing more and opens the form with what was typed; the next save goes once, with
 *    its check's seal only, and the message says where it landed; the list reads again and the
 *    card shows its next reason's button, which opens that project's panel on its Actions tab.
 *    "Take it off the list" closes the panel and its Undo puts the same row back. An add's Undo, on the message, works with the mouse while the Add pop-up
 *    is open, and the pop-up stays. On a phone, Back closes the panel's sheet after a tab change
 *    and a step, and leaves no panel under it. **By keyboard, at 1440px:** a card's button, its
 *    form, Save, Esc as Undo, then Save again; the panel's tabs with the arrow keys, Next and
 *    Previous.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Made-up names
 * only, and nothing is sent anywhere.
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
const ONLY = process.env.ONLY ?? null
const SIZES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]
const LAPTOP = { width: 1440, height: 900 }
const THEMES = ['light', 'dark']
/** A control's smallest height on touch (DESIGN.md "Touch"). */
const TAP = 44
/** The most an answer to a click or a key may take (DESIGN.md "Speed"). */
const REACT_MS = 200
const FOCUS = 'Focus follow-up projects'
const MAIN = 'main[data-slot="sidebar-inset"]'

// Any call that slips past the routes here fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const near = (a, b, by = 1.5) => Math.abs(a - b) <= by

// The made-up list and the ticks, read from the source by Vite (no port, no page).
const source = await createServer({
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
})
const { ALL_FEATURES } = await source.ssrLoadModule('/src/auth/can.ts')
const fixtures = await source.ssrLoadModule('/src/apps/strategy-meeting/projects/fixtures.ts')
const checks = await source.ssrLoadModule('/src/apps/strategy-meeting/projects/check-fixtures.ts')
const updates = await source.ssrLoadModule('/src/apps/strategy-meeting/updates/fixtures.ts')

// The website as people get it: built, then served.
const OUT = join(tmpdir(), 'contour-strategy-projects-check')
await build({ root: ROOT, logLevel: 'error', build: { outDir: OUT, emptyOutDir: true } })
const server = await preview({
  root: ROOT,
  logLevel: 'error',
  build: { outDir: OUT },
  preview: { host: '127.0.0.1', port: 5311, strictPort: false },
})
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5311/'

const NORTHWIND = fixtures.projectId(1)
const SAMPLE_LEGAL = fixtures.projectId(2)
const ACME_SOFTWARE = fixtures.projectId(3)
const CONTOSO_MEDIA = fixtures.projectId(15)
const NORTHWIND_FREIGHT = fixtures.projectId(17)
/** An Excel file's kind, as the server sends it. */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Someone with every tick: Run, and the Companies and Deals ticks. */
const RUNS = {
  auth_required: true,
  user: {
    id: '11111111-2222-3333-4444-555555555555',
    email: 'jo@example.test',
    username: 'jo',
    name: 'Jo Sample',
    position: null,
    role: 'admin',
    apps: ['companies', 'strategy_meeting'],
    features: ALL_FEATURES,
    hubspot: 'linked',
  },
  session: null,
  platform_admin_name: 'Jo Sample',
}

/** A rep with the Join tick alone. */
const JOINS = {
  ...RUNS,
  user: {
    ...RUNS.user,
    role: 'staff',
    apps: ['strategy_meeting'],
    features: ['strategy_meeting.join'],
  },
}

/** A Viewer with the Run tick: reads the monthly check, and changes nothing. */
const VIEWS = {
  ...RUNS,
  user: {
    ...RUNS.user,
    role: 'viewer',
    apps: ['strategy_meeting'],
    features: ['strategy_meeting.join', 'strategy_meeting.run'],
  },
}

/** Part 6's sizes: a phone, and the two laptops DESIGN.md names. */
const PART_SIX_SIZES = SIZES.filter((size) => [390, 1280, 1440].includes(size.width))

/** Part 6's list: the monthly check's tile, and the likely range under this quarter's total. */
const partSix = () =>
  fixtures.keyProjects({
    change: { list_check: checks.listCheckTile(), realistic_total: checks.realisticTotal() },
  })

/**
 * The monthly check as the server keeps it: a take or an undo is done at once, one version up,
 * and the next read shows it.
 */
function checkAnswers(start) {
  let now = start
  return {
    read: () => now,
    move(dealId, move) {
      const item = now.suggestions.find((one) => one.hubspot_deal_id === dealId)
      if (!item) return null
      const done = move === 'take'
      const version = (item.version ?? 0) + 1
      const id = item.project_id ?? fixtures.projectId(700)
      now = {
        ...now,
        suggestions: now.suggestions.map((one) =>
          one.hubspot_deal_id === dealId ? { ...one, done, version, project_id: id } : one,
        ),
      }
      return {
        id,
        hubspot_deal_id: dealId,
        deal_name: item.deal_name,
        company_name: item.company_name,
        group: item.group,
        focus: false,
        rating: null,
        strategy_on: null,
        on_list: item.kind === 'add' ? done : !done,
        version,
      }
    },
  }
}

/** Where the meeting's week is: the day before it, as the tests have it. */
const NOW = {
  phase: 'day_before',
  meeting_on: '2026-12-22',
  meeting_at: '2026-12-21T22:00:00Z',
  meeting_open: false,
  projects: 18,
  ready: 12,
  people: 6,
  people_ready: 4,
  mine: 2,
  mine_ready: 0,
  to_check: 2,
  minutes_to_send: false,
  my_actions_this_week: 3,
  can_run: true,
  ready_words: 'Ready means updated, or nothing new since the last update.',
  // This quarter's key projects, BD and CR: A$3.3M (Part 7).
  quarter_cents: 330_000_000,
}

const allOf = (list) =>
  list.groups.flatMap((group) => group.sections.flatMap((section) => section.projects))

/** Part 6's texts' sizes: a phone and a laptop. */
const TEXT_SIZES = SIZES.filter((size) => [390, 1440].includes(size.width))

/**
 * Part 6's texts in a panel, all written ahead (T6-1, T6-2, T6-4): Northwind's win plan and news;
 * Contoso Media, in Client relations since 2 Dec, with its handover note and no Research report.
 */
function textsOf(project) {
  if (project.id === NORTHWIND) {
    return { win_plan: fixtures.winPlan(), news: fixtures.projectNews() }
  }
  if (project.id === CONTOSO_MEDIA) {
    const research = {
      company_name: 'Contoso Media',
      city: 'Sydney',
      domain: 'contoso.example.com',
      hubspot_id: '4321',
      report_id: null,
      report_on: null,
    }
    return {
      win_plan: fixtures.noWinPlan('no_report', { research }),
      handover: fixtures.handoverNote(),
    }
  }
  return {}
}

/** The list with Northwind in the news, as the server marks a project once its news is written. */
function textsList() {
  const list = fixtures.keyProjects()
  return {
    ...list,
    groups: list.groups.map((group) => ({
      ...group,
      sections: group.sections.map((section) => ({
        ...section,
        projects: section.projects.map((project) =>
          project.id === NORTHWIND ? { ...project, in_the_news: true } : project,
        ),
      })),
    })),
  }
}

/** Research's free check for a company with no report yet (`GET /companies/research/current`). */
const NO_REPORT = {
  report: null,
  fresh: false,
  running: null,
  reuse_days: 30,
  cost_usd: '0.38',
  question: 'Research Contoso Media? About US$0.38.',
}

/** The list with each project changed by `change` (which gives the project back, or null to drop it). */
function listWith(list, change) {
  const gone = new Set()
  const groups = list.groups.map((group) => ({
    ...group,
    sections: group.sections.map((section) => ({
      ...section,
      projects: section.projects.flatMap((project) => {
        const next = change(project)
        if (next === null) gone.add(project.id)
        return next === null ? [] : [next]
      }),
    })),
  }))
  return { ...list, groups, cards: list.cards.filter((card) => !gone.has(card.project_id)) }
}

/**
 * The list once a card's one field was saved (PLAN-V40 choice 46): the row has the new date or
 * the next action, and the card shows its next reason, or leaves. `value` is what its check carried.
 */
function afterCardSave(list, id, only, value) {
  const next = listWith(list, (project) => {
    if (project.id !== id) return project
    if (only === 'next_action') {
      return {
        ...project,
        next_action: {
          what: value.next_action.what,
          due_on: value.next_action.due_on,
          owner: null,
          late: false,
          source: 'update',
        },
      }
    }
    const on = value.strategy_on ?? value.close_on
    return {
      ...project,
      ...(only === 'strategy_on' ? { strategy_on: on } : { close_on: on }),
      date_on: on,
      date_passed: false,
    }
  })
  return {
    ...next,
    cards: next.cards.flatMap((card) => {
      if (card.project_id !== id) return [card]
      const reasons = card.reasons.slice(1)
      return reasons.length > 0 ? [{ ...card, reasons }] : []
    }),
  }
}

/**
 * A page's own fake server for this list and this person: what was asked and sent, and the
 * answers. `check` answers the monthly check and its takes and undos (Part 6); without it they are
 * 404. `texts` adds Part 6's texts to a project's panel (`textsOf`), and answers a handover note's
 * edit and Research's free check.
 *
 * PLAN-V40 Part 6: it keeps the list as the page changes it. A project taken off leaves the list
 * and its Undo puts the same row back; a card's save (the check, which carries the value and
 * writes nothing, then the save with its seal) changes the row and the card; a tick on the panel's
 * Actions tab is kept.
 */
function fakeServer(start, me = RUNS, check = null, texts = null) {
  let list = start
  const sent = []
  const asked = []
  /** Each card's check, by its seal ("check-1"): the project, the field and the value it carried. */
  const seals = new Map()
  let sealed = 0
  /** The deals added from the pop-up, by their new project, so an add's Undo can take one off. */
  const added = new Map()
  /** Each project's actions, once read, so a tick is kept. */
  const actions = new Map()
  const actionsOf = (project) => {
    if (!actions.has(project.id)) actions.set(project.id, fixtures.projectActions(project).items)
    return actions.get(project.id)
  }
  const updateOf = (project, version) =>
    updates.northwind({
      project_id: project.id,
      version,
      company_name: project.company_name,
      deal_name: project.deal_name,
    })
  const canRun = me.user.role !== 'viewer' && me.user.features.includes('strategy_meeting.run')
  const answer = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    asked.push(`${method} ${path}`)
    if (method !== 'GET') {
      let body = null
      try {
        body = request.postDataJSON()
      } catch {
        body = null
      }
      sent.push({ method, path, search: url.search, body })
    }
    if (path === '/auth/me') return json(me)
    if (path === '/strategy-meeting/now') return json({ ...NOW, can_run: canRun })
    if (path === '/hubspot/syncs') return json([])
    if (path === '/strategy-meeting/projects' && method === 'GET') return json(list)
    // The Undo of "Take it off the list": the same row comes back, by the take off's version.
    const restore = /^\/strategy-meeting\/projects\/([^/]+)\/restore$/.exec(path)
    const back = restore ? allOf(start).find((item) => item.id === restore[1]) : undefined
    if (back && method === 'POST') {
      const body = request.postDataJSON()
      list = start
      return json({
        id: back.id,
        hubspot_deal_id: back.hubspot_deal_id,
        company_name: back.company_name,
        deal_name: back.deal_name,
        group: back.group,
        focus: back.focus,
        rating: back.rating,
        strategy_on: back.strategy_on,
        on_list: true,
        version: body.version + 1,
      })
    }
    if (path === '/strategy-meeting/projects' && method === 'POST') {
      const deal = request.postDataJSON()
      // Add to Key projects: the deal is on the list now (the list itself stays as it was here).
      const known = fixtures
        .suggestedDeals()
        .deals.find((item) => item.hubspot_deal_id === deal.hubspot_deal_id)
      added.set(fixtures.projectId(900), deal)
      return json(
        {
          id: fixtures.projectId(900),
          hubspot_deal_id: deal.hubspot_deal_id,
          company_name: known?.company_name ?? null,
          deal_name: known?.deal_name ?? 'A deal',
          group: deal.group,
          focus: deal.focus,
          rating: null,
          strategy_on: null,
          on_list: true,
          version: 1,
        },
        201,
      )
    }
    if (path === '/strategy-meeting/projects/export') {
      // The Excel file (PLAN-V40 choice 47): its kind, its name, and a zip's first bytes.
      return route.fulfill({
        status: 200,
        headers: {
          'content-type': XLSX,
          'content-disposition': `attachment; filename="key-projects-${list.today}.xlsx"`,
          'cache-control': 'no-store',
        },
        body: Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      })
    }
    if (path === '/strategy-meeting/projects/suggested') return json(fixtures.suggestedDeals())
    if (path === '/strategy-meeting/projects/deals') {
      return json({ deals: fixtures.suggestedDeals().deals.slice(0, 3) })
    }
    if (path === '/strategy-meeting/settings') return json(fixtures.meetingSettings())
    if (path === '/strategy-meeting/settings/people') return json(fixtures.minutesPeople())
    if (path === '/strategy-meeting/list-check' && method === 'GET' && check) {
      return json(check.read())
    }
    const move = /^\/strategy-meeting\/list-check\/([^/]+)\/(take|undo)$/.exec(path)
    const moved = move && method === 'POST' && check ? check.move(move[1], move[2]) : null
    if (moved) return json(moved)
    if (texts && path === '/companies/research/current') return json(NO_REPORT)
    const handover = /^\/strategy-meeting\/projects\/([^/]+)\/handover$/.exec(path)
    if (texts && handover && method === 'PUT') {
      // Saved as sent, one version up, and edited by this person.
      const body = request.postDataJSON()
      return json(
        fixtures.handoverNote({
          who: body.who,
          promised: body.promised,
          watch: body.watch,
          edited: true,
          edited_by: { id: me.user.id, name: me.user.name },
          edited_at: '2026-12-21T01:00:00Z',
          version: body.version + 1,
        }),
      )
    }
    // A card's save (PLAN-V40 choice 46, T6-7): the check carries the value and writes nothing;
    // the save sends back the check's seal, and nothing else.
    if (path === '/strategy-meeting/updates/preview' && method === 'POST') {
      const body = request.postDataJSON()
      return json({
        items: body.items.map((item) => {
          sealed += 1
          const seal = `check-${String(sealed)}`
          seals.set(seal, { id: item.project_id, only: body.only?.[0], value: body.value })
          return {
            project_id: item.project_id,
            update_id: null,
            version: 0,
            write_id: null,
            card_check: seal,
            changes: [],
            problem: null,
          }
        }),
      })
    }
    if (path === '/strategy-meeting/updates/save' && method === 'POST') {
      const body = request.postDataJSON()
      return json({
        items: body.items.map((item) => {
          const project = allOf(list).find((one) => one.id === item.project_id)
          const checked = seals.get(item.card_check)
          seals.delete(item.card_check)
          if (!checked) {
            return {
              project_id: item.project_id,
              saved: false,
              problem: 'This change needs a fresh check before it is saved. Press Save again.',
              where: null,
              card: updateOf(project, 1),
            }
          }
          list = afterCardSave(list, checked.id, checked.only, checked.value)
          return {
            project_id: item.project_id,
            saved: true,
            problem: null,
            // Contract by is HubSpot's close date; Strategy by and the next action stay here.
            where: checked.only === 'close_date' ? 'hubspot' : 'contour',
            card: updateOf(project, 1),
          }
        }),
      })
    }
    // A tick on the panel's Actions tab: kept, so the next read shows it.
    const tick = /^\/strategy-meeting\/actions\/([^/]+)\/(done|close|reopen)$/.exec(path)
    if (tick && method === 'POST') {
      for (const [projectId, rows] of actions) {
        const row = rows.find((one) => one.id === tick[1])
        if (!row) continue
        const after =
          tick[2] === 'reopen'
            ? { ...row, status: 'open', group: 'this_week', done_at: null, mark: null }
            : {
                ...row,
                status: tick[2] === 'done' ? 'done' : 'closed',
                group: 'done',
                done_at: '2026-12-21T01:00:00Z',
                mark:
                  tick[2] === 'done'
                    ? { kind: 'done', words: 'Done · in HubSpot' }
                    : { kind: 'closed', words: 'Closed' },
              }
        actions.set(
          projectId,
          rows.map((one) => (one.id === row.id ? after : one)),
        )
        return json({ action: after, where: 'hubspot', words: 'Done, and its HubSpot task too.' })
      }
    }
    const past = /^\/strategy-meeting\/projects\/([^/]+)\/(actions|meetings)$/.exec(path)
    const pastOf = past ? allOf(list).find((item) => item.id === past[1]) : undefined
    if (pastOf && method === 'GET') {
      if (past[2] === 'actions') return json(fixtures.projectActions(pastOf, actionsOf(pastOf)))
      const limit = Number(url.searchParams.get('limit') ?? 50)
      return json(fixtures.projectMeetings(pastOf, 2, limit))
    }
    const one = /^\/strategy-meeting\/projects\/([^/]+)$/.exec(path)
    const project = one ? allOf(list).find((item) => item.id === one[1]) : undefined
    if (project && method === 'GET') {
      const card = list.cards.find((item) => item.project_id === project.id) ?? null
      return json(fixtures.projectPanel(project, { card, ...(texts ? texts(project) : {}) }))
    }
    if (one && added.has(one[1]) && method === 'DELETE') {
      // An add's Undo: the deal is off the list again.
      const deal = added.get(one[1])
      added.delete(one[1])
      return json({
        id: one[1],
        hubspot_deal_id: deal.hubspot_deal_id,
        deal_name: 'A deal',
        company_name: null,
        group: deal.group,
        focus: deal.focus,
        rating: null,
        strategy_on: null,
        on_list: false,
        version: 2,
      })
    }
    if (project && method === 'DELETE') {
      // Take it off the list: it leaves the list, one version up.
      list = listWith(list, (item) => (item.id === project.id ? null : item))
      return json({
        id: project.id,
        hubspot_deal_id: project.hubspot_deal_id,
        deal_name: project.deal_name,
        company_name: project.company_name,
        group: project.group,
        focus: project.focus,
        rating: project.rating,
        strategy_on: project.strategy_on,
        on_list: false,
        version: project.version + 1,
      })
    }
    return json(
      {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: null,
        request_id: 'K0',
      },
      404,
    )
  }
  return { sent, asked, answer }
}

async function newPage(browser, size, theme, list, me = RUNS, check = null, texts = null) {
  const touch = size.width < 1024
  const context = await browser.newContext({
    viewport: size,
    colorScheme: theme,
    isMobile: touch,
    hasTouch: touch,
    acceptDownloads: true,
    // The built site has a service worker; the answers here must be the only ones.
    serviceWorkers: 'block',
  })
  await context.addInitScript((dark) => {
    window.localStorage.setItem('lead-finder-theme', dark ? 'dark' : 'light')
    // Each answer to a click or a key, by the browser's own clock (Event Timing).
    window.__answers = []
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) {
        if (entry.interactionId) window.__answers.push({ name: entry.name, ms: entry.duration })
      }
    }).observe({ type: 'event', durationThreshold: 16, buffered: true })
  }, theme === 'dark')
  await nameFocus(context)
  const page = await context.newPage()
  const server = fakeServer(list, me, check, texts)
  await page.route('**/api/v1/**', server.answer)
  return { context, page, server }
}

async function open(page, search = '') {
  // The dev server builds each file on its first ask, which can take a while on a busy laptop.
  await page.goto(`${base}strategy-meeting${search}`, { timeout: 120_000 })
  await page.locator('h1', { hasText: 'Key projects' }).waitFor({ timeout: 60_000 })
  await page
    .locator('[data-slot="key-project-list"], [data-slot="empty-state"]')
    .first()
    .waitFor({ timeout: 30_000 })
  await page.evaluate(() => document.fonts.ready)
  // The splash plays over the page as the website opens, then lifts away: the page is the
  // person's only once it is gone.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 30_000 })
  // The motion kit's first frames, then nothing moves.
  await page.waitForTimeout(500)
}

/**
 * A picture of the whole page, or (`whole` false) of the screen, for a layer over the page. A
 * whole-page picture turns Chromium's touch off for the rest of that page, so a part that
 * measures touch sizes afterwards takes the screen only.
 */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: whole })
}

/**
 * Sideways scroll, and anything past the screen's edge or cut inside its box, under `root`. What a
 * box of its own clips counts only as far as that box shows it (the kit's own check, as is).
 */
function measure(page, root) {
  return page.evaluate((selector) => {
    const width = document.documentElement.clientWidth
    const clips = (element) => ['hidden', 'clip'].includes(getComputedStyle(element).overflowX)
    const cut = []
    for (const element of document.querySelectorAll(`${selector} *`)) {
      // The top bar's last crumb shortens with "…" on a 360px phone, by the shell's design: the
      // page's own heading says the name in full.
      if (element.matches('[data-slot="breadcrumb-page"]')) continue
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
  }, root)
}

function fits(fit, at) {
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
}

/** The tile row: its width and each tile's place. */
function tileRow(page) {
  return page.evaluate(() => {
    const row = document.querySelector('[data-slot="tile-row"]')
    return {
      width: row?.getBoundingClientRect().width ?? 0,
      tiles: [...(row?.children ?? [])].map((tile) => {
        const rect = tile.getBoundingClientRect()
        return { name: tile.getAttribute('data-tile'), top: rect.top, width: rect.width }
      }),
    }
  })
}

function checkTiles(row, at) {
  const names = row.tiles.map((tile) => tile.name)
  check(
    JSON.stringify(names) === JSON.stringify(['now', 'this-quarter', 'changed']),
    `${at}: the tiles are Now, This quarter and Changed (${names.join(', ')})`,
  )
  const [now, quarter, changed] = row.tiles
  if (!now || !quarter || !changed) return
  if (row.width >= 672) {
    check(
      near(now.top, quarter.top) && near(quarter.top, changed.top),
      `${at}: the three tiles are in one row`,
    )
    check(
      near(now.width, quarter.width) && near(quarter.width, changed.width),
      `${at}: the three tiles are one width`,
    )
  } else {
    check(near(now.width, row.width), `${at}: Now is the whole width`)
    check(
      near(quarter.top, changed.top) && near(quarter.width, changed.width),
      `${at}: This quarter and Changed are side by side`,
    )
  }
}

/** Part 6's row: Now, This quarter, Changed and the monthly check. */
function checkFourTiles(row, at) {
  const names = row.tiles.map((tile) => tile.name)
  check(
    JSON.stringify(names) === JSON.stringify(['now', 'this-quarter', 'changed', 'list-check']),
    `${at}: the tiles are Now, This quarter, Changed and the monthly check (${names.join(', ')})`,
  )
  const [now, quarter, changed, monthly] = row.tiles
  if (!now || !quarter || !changed || !monthly) return
  const others = [quarter, changed, monthly]
  if (row.width >= 768) {
    check(
      others.every((tile) => near(tile.top, now.top)),
      `${at}: the four tiles are in one row`,
    )
    check(
      others.every((tile) => near(tile.width, now.width)),
      `${at}: the four tiles are one width`,
    )
  } else {
    check(near(now.width, row.width), `${at}: Now is the whole width`)
    check(
      near(quarter.top, changed.top) && near(quarter.width, changed.width),
      `${at}: This quarter and Changed are side by side`,
    )
    check(
      near(monthly.width, row.width) && monthly.top > quarter.top,
      `${at}: the monthly check is the whole width, under them`,
    )
  }
}

/** The first list's heads and rows, with each part's place (the kit's check, as is). */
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
    const lined = shapes.rows.every((candidate) =>
      PARTS.every(
        (name, index) =>
          candidate.parts[name] &&
          near(candidate.parts[name].left, shapes.heads[index]?.left ?? -99),
      ),
    )
    check(lined, `${at}: each fact of a row is under its head`)
    const valued = shapes.rows.filter((candidate) => candidate.money)
    check(
      valued.length > 0 &&
        valued.every((candidate) => near(candidate.money.right, candidate.parts.value.right)),
      `${at}: the value is right-aligned`,
    )
  }
}

/**
 * On a card, a BD row's strategy date shows only when its mark is about it: Northwind's "Moved
 * twice" and Acme's "Date passed" point at a date the card shows, and Sample Legal keeps the card
 * short with the contract date alone.
 */
function cardDates(page) {
  return page.evaluate(
    (rows) =>
      rows.map(({ name, id, date }) => {
        const time = document.querySelector(
          `[data-row-id="${id}"] [data-part="dates"] time[datetime="${date}"]`,
        )
        const line = time?.closest('p')
        const shown = Boolean(
          line &&
          getComputedStyle(line).display !== 'none' &&
          line.getBoundingClientRect().height > 0,
        )
        return { name, shown }
      }),
    [
      { name: 'Northwind', id: NORTHWIND, date: '2026-12-29' },
      { name: 'Acme', id: ACME_SOFTWARE, date: '2026-12-09' },
      { name: 'Sample Legal', id: SAMPLE_LEGAL, date: '2026-12-29' },
    ],
  )
}

function checkCardDates(dates, at) {
  const shown = (name) => dates.find((row) => row.name === name)?.shown
  check(
    shown('Northwind') === true && shown('Acme') === true,
    `${at}: a card shows the strategy date its mark is about (Moved twice, Date passed)`,
  )
  check(
    shown('Sample Legal') === false,
    `${at}: a card with no date mark shows the contract date alone`,
  )
}

/**
 * The controls under `root` shorter than a finger: a row's own text buttons are the row's. With
 * `skipTicks`, tick boxes aren't measured: their 16px square's hit area grows to 44px on touch.
 * A control's room counts what its invisible `::after` adds, as a card's name does (the whole
 * card reaches it) and a small link's does.
 */
function smallControls(page, root, skipTicks = false) {
  return page.evaluate(
    ({ selector, tap, skip }) => {
      const room = (control) => {
        const height = control.getBoundingClientRect().height
        const after = getComputedStyle(control, '::after')
        if (after.content === 'none' || after.position !== 'absolute') return height
        return Math.max(height, Number.parseFloat(after.height) || 0)
      }
      return [
        ...document.querySelectorAll(
          `${selector} :is(button, input, a[data-slot=button], [role=tab], [role=radio], [role=checkbox], [role=switch], [role=combobox])`,
        ),
      ]
        .filter((control) => !control.closest('[data-row-id], [data-action-row]'))
        .filter((control) => !(skip && control.getAttribute('role') === 'checkbox'))
        .map((control) => ({
          name: (control.getAttribute('aria-label') ?? control.textContent ?? '').trim(),
          shown: control.getBoundingClientRect().height,
          height: room(control),
        }))
        .filter((control) => control.shown > 0 && control.height < tap - 0.5)
    },
    { selector: root, tap: TAP, skip: skipTicks },
  )
}

function checkTaps(small, at) {
  check(
    small.length === 0,
    `${at}: every control is ${String(TAP)}px tall or more ${small
      .slice(0, 4)
      .map((control) => `${control.name.slice(0, 24)} ${control.height.toFixed(0)}px`)
      .join(', ')}`,
  )
}

async function checkSize(browser, size, theme) {
  const at = `${String(size.width)}px ${theme}`
  const touch = size.width < 1024
  const { context, page } = await newPage(browser, size, theme, fixtures.keyProjects())
  await open(page)
  check(
    (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === theme,
    `${at}: the page is ${theme}`,
  )
  fits(await measure(page, MAIN), at)
  checkTiles(await tileRow(page), at)
  const shape = size.width < 640 ? 'card' : size.width < 1280 ? 'lines' : 'table'
  checkShapes(await projectShapes(page), `${at}, ${shape}`, shape)
  if (shape === 'card') checkCardDates(await cardDates(page), at)
  if (touch) checkTaps(await smallControls(page, MAIN), at)

  // A project's panel: beside the list from a tablet up, from the bottom on a phone.
  const row = `[data-row-id="${NORTHWIND}"] [data-part="project"] button`
  await page.locator(row).first().click()
  const panel = page.getByRole('dialog', { name: 'Northwind Traders' })
  await panel.waitFor({ timeout: 15_000 })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  const box = await panel.boundingBox()
  if (size.width < 640) {
    check(
      (await panel.getAttribute('data-slot')) === 'bottom-sheet' &&
        near(box?.width ?? 0, size.width) &&
        near((box?.y ?? 0) + (box?.height ?? 0), size.height),
      `${at}: the panel comes up from the bottom, the whole width`,
    )
  } else {
    check(
      near(box?.width ?? 0, 576) && near((box?.x ?? 0) + (box?.width ?? 0), size.width),
      `${at}: the panel is beside the list, 576px wide (${String(box?.width)}px)`,
    )
  }
  const panelFit = await measure(page, '[role="dialog"]')
  fits(panelFit, `${at}, panel`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, panel`)

  // The pictures come last: after a full-page picture, Chromium drew the 768px panel's controls at
  // their mouse sizes, as if the screen were no longer touched.
  await shot(page, `key-projects-panel-${String(size.width)}-${theme}`)
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    (await focusIs(page, row)) && new URL(page.url()).searchParams.get('project') === null,
    `${at}: Esc closes the panel, and the focus is back on its row (${await focusedWords(page)})`,
  )
  await shot(page, `key-projects-${String(size.width)}-${theme}`)
  await context.close()
}

/**
 * Gives each page a way to name the focused control as a screen reader would, near enough: its
 * own label, the label it points at, a <label> for it, then its own words.
 */
function nameFocus(context) {
  return context.addInitScript(() => {
    window.__focusName = () => {
      const element = document.activeElement
      if (!element || element === document.body) return null
      const labelledBy = element.getAttribute('aria-labelledby')
      const pointed = labelledBy
        ? labelledBy
            .split(' ')
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join(' ')
        : ''
      const label = 'labels' in element && element.labels?.[0] ? element.labels[0].textContent : ''
      return (
        element.getAttribute('aria-label') ??
        (pointed || label || element.textContent || '')
      ).trim()
    }
  })
}

/** What the focus is on, for the trail. */
function focusedWords(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    const name = window.__focusName()
    if (!element || name === null) return 'nothing'
    return `${element.getAttribute('role') ?? element.tagName.toLowerCase()} "${name.slice(0, 30)}"`
  })
}

/** Whether the focus is on `selector` (and its name starts with `text`, when given). */
function focusIs(page, selector, text) {
  return page.evaluate(
    ({ selector: wanted, words }) => {
      const element = document.activeElement
      if (!element || !element.matches(wanted)) return false
      return !words || (window.__focusName() ?? '').startsWith(words)
    },
    { selector, words: text ?? null },
  )
}

/** Presses Tab until the focus is on `selector` (with `text`), or gives up and shows the trail. */
async function tabTo(page, selector, text, most = 90) {
  const trail = []
  for (let presses = 0; presses <= most; presses += 1) {
    if (await focusIs(page, selector, text)) return true
    trail.push(await focusedWords(page))
    if (presses < most) await page.keyboard.press('Tab')
  }
  console.log(`      Tab went: ${trail.slice(-25).join(' > ')}`)
  return false
}

const pause = (page, ms = 350) => page.waitForTimeout(ms)

async function checkKeyboard(browser) {
  const at = 'keyboard, 1440px'
  const { context, page } = await newPage(browser, LAPTOP, 'light', fixtures.keyProjects())
  await open(page)
  const fold = `section[aria-label="${FOCUS}"] :is(h2, h3) > button`

  // The folded section, from the top of the page.
  check(await tabTo(page, fold), `${at}: Tab reaches the folded Focus follow-up section`)
  const before = await page.locator(fold).getAttribute('aria-expanded')
  await page.keyboard.press('Enter')
  await pause(page)
  check(
    before === 'false' && (await page.locator(fold).getAttribute('aria-expanded')) === 'true',
    `${at}: Enter opens the folded section`,
  )

  // On round to the tiles: "Show only these".
  check(
    await tabTo(page, '[data-tile="changed"] button', 'Show only these'),
    `${at}: Tab reaches "Show only these"`,
  )
  await page.keyboard.press('Enter')
  await pause(page)
  const line = page.locator('[data-slot="filter-line"]')
  check(
    ((await line.textContent()) ?? '').includes('Showing 6 of 18 projects.'),
    `${at}: "Show only these" says "Showing 6 of 18 projects."`,
  )

  // The group tabs, with the arrow keys.
  check(await tabTo(page, '[role="tab"][data-group="bd"]'), `${at}: Tab reaches the group tabs`)
  await page.keyboard.press('ArrowRight')
  await pause(page)
  check(
    (await page.locator('[role="tab"][data-group="cr"]').getAttribute('aria-selected')) ===
      'true' && new URL(page.url()).searchParams.get('tab') === 'cr',
    `${at}: the right arrow picks Client relations, kept in the address`,
  )
  await page.keyboard.press('ArrowLeft')
  await pause(page)

  // Show all: the focus goes on to the search.
  check(
    await tabTo(page, '[data-slot="filter-line"] button', 'Show all'),
    `${at}: Tab reaches "Show all"`,
  )
  await page.keyboard.press('Enter')
  await pause(page)
  check((await line.count()) === 0, `${at}: "Show all" takes the filter away`)
  check(
    await focusIs(page, 'input[type="search"]'),
    `${at}: after "Show all" the focus is on the search (${await focusedWords(page)})`,
  )

  // A row's panel, Edit, and back.
  const row = `[data-row-id="${NORTHWIND}"] [data-part="project"] button`
  check(await tabTo(page, row), `${at}: Tab reaches Northwind Traders' row`)
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog', { name: 'Northwind Traders' })
  await panel.waitFor({ timeout: 15_000 })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await pause(page, 600)
  check(
    new URL(page.url()).searchParams.get('project') === NORTHWIND,
    `${at}: Enter opens the project's panel, kept in the address`,
  )
  check(await tabTo(page, '[data-edit-project]', undefined, 60), `${at}: Tab reaches Edit`)
  await page.keyboard.press('Enter')
  await pause(page)
  check(
    (await panel.getByRole('form').count()) === 1 &&
      (await focusIs(page, '[role="radio"]', 'Business development')),
    `${at}: Edit opens its form, with the focus on its first choice`,
  )
  check(
    await tabTo(page, 'button[type="submit"]', 'Save', 20),
    `${at}: Tab goes through the form to Save`,
  )
  await page.keyboard.press('Escape')
  await pause(page)
  check(
    (await panel.count()) === 1 &&
      (await panel.getByRole('form').count()) === 0 &&
      (await focusIs(page, '[data-edit-project]')),
    `${at}: Esc leaves the form, the panel stays, and the focus is back on Edit`,
  )
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    (await focusIs(page, row)) && new URL(page.url()).searchParams.get('project') === null,
    `${at}: Esc closes the panel and the focus goes back to the row (${await focusedWords(page)})`,
  )

  // Meeting settings, through to Save, and back.
  const settings = '[data-slot="meeting-settings-button"]'
  check(await tabTo(page, settings), `${at}: Tab reaches Meeting settings`)
  await page.keyboard.press('Enter')
  const settingsBox = page.getByRole('dialog', { name: 'Meeting settings' })
  await settingsBox.getByRole('form').waitFor({ timeout: 15_000 })
  await pause(page)
  check(
    await tabTo(page, 'button[type="submit"]', 'Save settings', 30),
    `${at}: Tab goes through Meeting settings to "Save settings"`,
  )
  await page.keyboard.press('Escape')
  await settingsBox.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(await focusIs(page, settings), `${at}: Esc gives the focus back to Meeting settings`)

  // Add to Key projects: a search, Add by keyboard, and back.
  const add = '[data-slot="key-project-list"] button'
  check(await tabTo(page, add, 'Add to Key projects'), `${at}: Tab reaches "Add to Key projects"`)
  await page.keyboard.press('Enter')
  const addBox = page.getByRole('dialog', { name: 'Add to Key projects' })
  await addBox.waitFor({ timeout: 15_000 })
  await pause(page)
  check(
    await focusIs(page, 'input[type="search"]'),
    `${at}: Add opens with the focus on its search`,
  )
  await page.keyboard.type('north')
  await addBox.getByRole('list').waitFor({ timeout: 10_000 })
  await pause(page, 500)
  check(
    await tabTo(page, '[role="dialog"] li button', 'Add', 20),
    `${at}: Tab reaches a deal's Add`,
  )
  await page.keyboard.press('Enter')
  await pause(page, 500)
  check(
    (await addBox.getByRole('status').first().textContent()) === 'Added',
    `${at}: Enter adds the deal, and its row says "Added"`,
  )
  await page.keyboard.press('Escape')
  await addBox.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(await focusIs(page, add, 'Add to Key projects'), `${at}: Esc gives the focus back to Add`)
  await context.close()

  // Set up Key projects, on an empty list.
  const first = await newPage(browser, LAPTOP, 'light', fixtures.emptyList())
  await open(first.page)
  const setUp = 'button'
  check(
    await tabTo(first.page, setUp, 'Set up Key projects'),
    `${at}: Tab reaches "Set up Key projects" on an empty list`,
  )
  await first.page.keyboard.press('Enter')
  const setUpBox = first.page.getByRole('dialog', { name: 'Set up Key projects' })
  await setUpBox.getByRole('list').waitFor({ timeout: 15_000 })
  await pause(first.page)
  check(
    await tabTo(first.page, '[role="checkbox"]', 'Northwind Traders', 20),
    `${at}: Tab reaches the first suggested deal`,
  )
  await first.page.keyboard.press('Space')
  await pause(first.page)
  check(
    (await first.page.evaluate(() => document.activeElement?.getAttribute('aria-checked'))) ===
      'false',
    `${at}: Space unticks a deal`,
  )
  check(
    await tabTo(first.page, '[role="dialog"] button', 'Add 2 to Key projects', 30),
    `${at}: Tab reaches "Add 2 to Key projects"`,
  )
  await first.page.keyboard.press('Escape')
  await setUpBox.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(first.page)
  check(
    await focusIs(first.page, setUp, 'Set up Key projects'),
    `${at}: Esc gives the focus back to "Set up Key projects"`,
  )
  await first.context.close()
}

/** The answers to clicks and keys since the last call, by the browser's own clock. */
async function answers(page) {
  await pause(page, 400)
  return page.evaluate(() => {
    const all = window.__answers
    window.__answers = []
    return all
  })
}

/** How many times each click is timed: seven agents share this laptop's four cores. */
const TRIES = 3

/** The slowest answer to one click or key, in ms. */
async function timed(page, act) {
  await act()
  const list = await answers(page)
  return Math.max(0, ...list.map((item) => item.ms))
}

/** The middle of the tries: one slow frame while another job runs isn't the page's. */
function checkSpeed(times, at, what) {
  const middle = [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0
  check(
    middle <= REACT_MS,
    `${at}: ${what} answers in ${middle.toFixed(0)}ms (${times.map((ms) => ms.toFixed(0)).join(', ')})`,
  )
}

async function checkSixty(browser) {
  const at = '60 projects, 1440px'
  const long = fixtures.longList(60)
  const { context, page } = await newPage(browser, LAPTOP, 'light', long)
  await open(page)
  await answers(page)

  // Each click a few times, back and forth; the list ends as it started, Focus follow-up open.
  const fold = page.locator(`section[aria-label="${FOCUS}"] :is(h2, h3) > button`)
  const opening = []
  for (let round = 0; round < TRIES; round += 1) {
    if (round > 0) await timed(page, () => fold.click())
    opening.push(await timed(page, () => fold.click()))
  }
  checkSpeed(opening, at, 'opening Focus follow-up')
  const bdRows = await page.locator('[data-row-id]').count()

  const only = []
  const all = []
  for (let round = 0; round < TRIES; round += 1) {
    only.push(
      await timed(page, () => page.getByRole('button', { name: 'Show only these' }).click()),
    )
    all.push(
      await timed(page, () => page.getByRole('button', { name: 'Show all projects' }).click()),
    )
  }
  checkSpeed(only, at, '"Show only these"')
  checkSpeed(all, at, '"Show all projects"')

  const cr = []
  const bd = []
  let crRows = 0
  for (let round = 0; round < TRIES; round += 1) {
    cr.push(await timed(page, () => page.locator('[role="tab"][data-group="cr"]').click()))
    crRows = await page.locator('[data-row-id]').count()
    bd.push(await timed(page, () => page.locator('[role="tab"][data-group="bd"]').click()))
  }
  checkSpeed(cr, at, 'Client relations')
  checkSpeed(bd, at, 'Business development')
  check(
    bdRows + crRows === 60,
    `${at}: every project is drawn (${String(bdRows)} + ${String(crRows)})`,
  )

  // The search: each key, then the list after its pause.
  const longTasks = await page.evaluate(async () => {
    const tasks = []
    const watch = new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) tasks.push(entry.duration)
    })
    watch.observe({ type: 'longtask' })
    window.__stopWatch = () => {
      watch.disconnect()
      return tasks
    }
    return true
  })
  check(longTasks, `${at}: the browser can time long tasks`)
  await page.getByRole('searchbox', { name: 'Search key projects' }).pressSequentially('north', {
    delay: 60,
  })
  await page.locator('[data-slot="filter-line"]').waitFor({ timeout: 5_000 })
  // Every key counts here: the slowest of them.
  const keys = await answers(page)
  checkSpeed([Math.max(0, ...keys.map((item) => item.ms))], at, 'each key in the search')
  const tasks = await page.evaluate(() => window.__stopWatch())
  const longest = Math.max(0, ...tasks)
  check(
    longest <= REACT_MS,
    `${at}: the search's list comes with no task over ${String(REACT_MS)}ms (${longest.toFixed(0)}ms)`,
  )
  await shot(page, 'key-projects-60')
  await context.close()
}

async function checkJoinAndExport(browser) {
  const at = 'Join tick, 1440px'
  const { context, page, server } = await newPage(
    browser,
    LAPTOP,
    'light',
    fixtures.keyProjects(),
    JOINS,
  )
  await open(page)
  check(
    (await page.locator('[data-slot="meeting-settings-button"]').count()) === 0 &&
      (await page.getByRole('link', { name: 'Start meeting' }).count()) === 0 &&
      (await page.getByRole('button', { name: 'Add to Key projects' }).count()) === 0,
    `${at}: no Meeting settings, no Start meeting and no Add`,
  )
  await page.locator(`[data-row-id="${SAMPLE_LEGAL}"] [data-part="project"] button`).click()
  const panel = page.getByRole('dialog', { name: 'Sample Legal' })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  check(
    (await panel.locator('[data-edit-project]').count()) === 0,
    `${at}: no Edit on someone else's project`,
  )
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached', timeout: 10_000 })

  const download = page.waitForEvent('download', { timeout: 15_000 })
  const answered = page.waitForResponse((response) => response.url().endsWith('/projects/export'))
  await page.getByRole('button', { name: 'Export to Excel' }).click()
  const file = await download
  const kind = (await answered).headers()['content-type']
  check(
    file.suggestedFilename() === 'key-projects-2026-12-21.xlsx',
    `${at}: Export to Excel downloads ${file.suggestedFilename()}`,
  )
  check(kind === XLSX, `${at}: the file is an Excel file (${String(kind)})`)
  check(server.sent.length === 0, `${at}: nothing was changed (${String(server.sent.length)})`)
  await context.close()
}

const WHY = '[data-tile="this-quarter"] [data-slot="likely-range"] button'
const REVIEW = '[data-slot="list-check-button"]'

/** Whether `inner` sits inside `outer`, both on the page. */
function inside(page, inner, outer) {
  return page.evaluate(
    ({ a, b }) => {
      const one = document.querySelector(a)?.getBoundingClientRect()
      const two = document.querySelector(b)?.getBoundingClientRect()
      if (!one || !two) return false
      return (
        one.left >= two.left - 1 &&
        one.right <= two.right + 1 &&
        one.top >= two.top - 1 &&
        one.bottom <= two.bottom + 1
      )
    },
    { a: inner, b: outer },
  )
}

/** Whether a box is whole on the screen. */
function onScreen(box, size) {
  return (
    Boolean(box) &&
    box.x >= -1 &&
    box.y >= -1 &&
    box.x + box.width <= size.width + 1 &&
    box.y + box.height <= size.height + 1
  )
}

/** Part 6 at one size and theme: the fourth tile, the likely range, and Keep the list right. */
async function checkPartSix(browser, size, theme) {
  const at = `${String(size.width)}px ${theme}, Part 6`
  const touch = size.width < 1024
  const { context, page, server } = await newPage(
    browser,
    size,
    theme,
    partSix(),
    RUNS,
    checkAnswers(checks.listCheck()),
  )
  await open(page)
  fits(await measure(page, MAIN), at)
  checkFourTiles(await tileRow(page), at)
  if (touch) checkTaps(await smallControls(page, '[data-slot="tile-row"]'), `${at}, tiles`)
  const monthly = page.locator('[data-tile="list-check"]')
  check(
    ((await monthly.textContent()) ?? '').includes('2 to add, 1 to drop'),
    `${at}: the monthly check's tile says "2 to add, 1 to drop"`,
  )

  // The likely range, inside This quarter, and its "Why?" note.
  const range = page.locator('[data-tile="this-quarter"] [data-slot="likely-range"]')
  check(
    ((await range.textContent()) ?? '').includes('Likely A$13.2M to A$14.9M'),
    `${at}: This quarter says "Likely A$13.2M to A$14.9M"`,
  )
  check(
    await inside(page, '[data-slot="likely-range"]', '[data-tile="this-quarter"]'),
    `${at}: the likely range sits inside its tile`,
  )
  await page.locator(WHY).click()
  const note = page.locator('[data-slot="likely-why"]')
  await note.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  check(onScreen(await note.boundingBox(), size), `${at}: "Why?" opens its note on the screen`)
  fits(await measure(page, '[data-slot="likely-why"]'), `${at}, Why?`)
  if (touch) checkTaps(await smallControls(page, '[data-slot="likely-why"]'), `${at}, Why?`)
  await shot(page, `key-projects-why-${String(size.width)}-${theme}`, false)
  await page.keyboard.press('Escape')
  await note.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, WHY, 'Why?'),
    `${at}: Esc closes the note, and the focus is back on "Why?" (${await focusedWords(page)})`,
  )

  // Keep the list right: from the bottom on a phone, a dialog on a laptop.
  await page.locator(REVIEW).click()
  const box = page.getByRole('dialog', { name: 'Keep the list right' })
  await box.getByText(/^Checked on/).waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  const rect = await box.boundingBox()
  if (size.width < 640) {
    check(
      (await box.getAttribute('data-slot')) === 'bottom-sheet' &&
        near(rect?.width ?? 0, size.width) &&
        near((rect?.y ?? 0) + (rect?.height ?? 0), size.height),
      `${at}: Keep the list right comes up from the bottom, the whole width`,
    )
  } else {
    check(
      near(rect?.width ?? 0, 672) && onScreen(rect, size),
      `${at}: Keep the list right is a dialog on the screen, 672px wide (${String(rect?.width)}px)`,
    )
  }
  fits(await measure(page, '[role="dialog"]'), `${at}, Keep the list right`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, Keep the list right`)

  // An add, done in place: the row says so, and Undo takes the button's place.
  await box.getByRole('button', { name: 'Add to this quarter, Fabrikam Freight' }).click()
  await box.getByRole('button', { name: 'Undo, Fabrikam Freight' }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  check(
    await box.locator('li[data-deal-id="9501"]').getByText('Added to the list').isVisible(),
    `${at}: "Add to this quarter" says "Added to the list", with Undo`,
  )
  check(
    server.sent.some(
      (one) => one.method === 'POST' && one.path === '/strategy-meeting/list-check/9501/take',
    ),
    `${at}: the add was sent`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, after an add`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, after an add`)
  await shot(page, `keep-the-list-right-${String(size.width)}-${theme}`, false)
  await page.keyboard.press('Escape')
  await box.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, REVIEW, 'Review'),
    `${at}: Esc closes Keep the list right, and the focus is back on Review (${await focusedWords(page)})`,
  )
  await context.close()
}

/** Part 6 by keyboard alone, on a laptop. */
async function checkPartSixKeys(browser) {
  const at = 'keyboard, 1440px, Part 6'
  const { context, page } = await newPage(
    browser,
    LAPTOP,
    'light',
    partSix(),
    RUNS,
    checkAnswers(checks.listCheck()),
  )
  await open(page)

  // "Why?", then a project at risk's panel, and back.
  check(await tabTo(page, WHY, 'Why?'), `${at}: Tab reaches "Why?"`)
  await page.keyboard.press('Enter')
  const note = page.locator('[data-slot="likely-why"]')
  await note.waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    await page.evaluate(() => Boolean(document.activeElement?.closest('[data-slot="likely-why"]'))),
    `${at}: Enter opens the note, with the focus in it (${await focusedWords(page)})`,
  )
  check(
    await tabTo(page, '[data-slot="likely-why"] button', 'Open Sample Legal', 4),
    `${at}: Tab reaches "Open Sample Legal" in the note`,
  )
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog', { name: 'Sample Legal' })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  check(
    new URL(page.url()).searchParams.get('project') === SAMPLE_LEGAL,
    `${at}: Enter on a project at risk opens its panel`,
  )
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, WHY, 'Why?'),
    `${at}: Esc closes the panel, and the focus is back on "Why?" (${await focusedWords(page)})`,
  )

  // Keep the list right: Review, the first button, an add and its Undo, and back to Review.
  check(await tabTo(page, REVIEW, 'Review'), `${at}: Tab reaches Review`)
  await page.keyboard.press('Enter')
  const box = page.getByRole('dialog', { name: 'Keep the list right' })
  await box.getByText(/^Checked on/).waitFor({ timeout: 15_000 })
  await pause(page)
  check(
    await focusIs(page, '[data-slot="list-check-body"]'),
    `${at}: Keep the list right opens on its first lines (${await focusedWords(page)})`,
  )
  const add = 'Add to this quarter, Fabrikam Freight'
  await page.keyboard.press('Tab')
  check(
    await focusIs(page, '[role="dialog"] button', add),
    `${at}: Tab goes on to the first suggestion's button (${await focusedWords(page)})`,
  )
  await page.keyboard.press('Enter')
  await box.getByRole('button', { name: 'Undo, Fabrikam Freight' }).waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, '[role="dialog"] button', 'Undo, Fabrikam Freight'),
    `${at}: Enter adds it, and the focus stays on its button, now Undo (${await focusedWords(page)})`,
  )
  await page.keyboard.press('Enter')
  await box.getByRole('button', { name: add }).waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, '[role="dialog"] button', add),
    `${at}: Enter on Undo takes it back, and the focus stays (${await focusedWords(page)})`,
  )
  await page.keyboard.press('Escape')
  await box.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, REVIEW, 'Review'),
    `${at}: Esc gives the focus back to Review (${await focusedWords(page)})`,
  )
  await context.close()
}

/** A Viewer with the Run tick: reads Keep the list right, and has no button that changes it. */
async function checkViewer(browser) {
  const at = 'Viewer, 1440px, Part 6'
  const { context, page, server } = await newPage(
    browser,
    LAPTOP,
    'light',
    partSix(),
    VIEWS,
    checkAnswers(checks.listCheck()),
  )
  await open(page)
  await page.locator(REVIEW).click()
  const box = page.getByRole('dialog', { name: 'Keep the list right' })
  await box.getByText(/^Checked on/).waitFor({ timeout: 15_000 })
  const buttons = (await box.getByRole('button').allTextContents()).map((words) => words.trim())
  check(
    JSON.stringify([...buttons].sort()) === JSON.stringify(['Close', 'Done']),
    `${at}: the check reads whole, with no button that changes the list (${buttons.join(', ')})`,
  )
  check(
    (await box.locator('li').count()) === 3,
    `${at}: every suggestion shows (${String(await box.locator('li').count())})`,
  )
  check(server.sent.length === 0, `${at}: nothing was changed (${String(server.sent.length)})`)
  await context.close()
}

/** What a page asked that only AI could answer, or that would start a research: none. */
const AI_ASK = /\/(ai|claude|research|win-plan|news)(\/|$)/

/**
 * A panel's tab, picked: a click on a laptop, a tap on touch. The content's still frames settle.
 */
async function pickTab(page, panel, name, touch) {
  const tab = panel.getByRole('tab', { name })
  if (touch) await tab.tap()
  else await tab.click()
  await panel.getByRole('tabpanel', { name }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
}

/** Part 6's texts in a panel at one size and theme (T6-1, T6-2, T6-4). */
async function checkTexts(browser, size, theme) {
  const at = `${String(size.width)}px ${theme}, Part 6's texts`
  const touch = size.width < 1024
  const { context, page, server } = await newPage(
    browser,
    size,
    theme,
    textsList(),
    RUNS,
    null,
    textsOf,
  )
  await open(page, `?project=${NORTHWIND}`)
  const northwind = page.getByRole('dialog', { name: 'Northwind Traders' })
  await northwind.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)

  // The row's mark and the panel's part: the same words, the same icon.
  const mark = page
    .locator(`[data-row-id="${NORTHWIND}"] [data-slot="badge"]`)
    .filter({ hasText: 'In the news' })
  const news = northwind.locator('section[aria-label="In the news"]')
  check(
    (await mark.count()) === 1 && (await mark.locator('svg.lucide-newspaper').count()) === 1,
    `${at}: Northwind's row is marked "In the news", with the newspaper`,
  )
  check(
    (await news.count()) === 1 && (await news.locator('h3 svg.lucide-newspaper').count()) === 1,
    `${at}: its panel's Status has "In the news", with the same newspaper`,
  )
  check(
    (await news.locator('li').count()) === 2 &&
      (await news.getByRole('link', { name: /^example\.com/ }).count()) === 1,
    `${at}: two news items, each source a link`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, Status with news`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, Status with news`)

  await pickTab(page, northwind, 'Win plan', touch)
  const plan = northwind.locator('[data-slot="win-plan"]')
  check(
    (await plan.locator('dt').allTextContents()).join(', ') ===
      'Who decides, What to pitch, Main risk',
    `${at}: the win plan's three lines`,
  )
  check(
    (await plan.getByRole('link', { name: /^Research report, 3 Dec/ }).count()) === 1 &&
      (await plan.getByRole('link', { name: /^Call with their CFO on 2 Dec/ }).count()) === 1,
    `${at}: the report's and the call's sources are links`,
  )
  check(
    (await plan.locator('section[aria-label="Ask in the meeting"] li').count()) === 2,
    `${at}: two questions to ask in the meeting`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, Win plan`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, Win plan`)
  await shot(page, `key-projects-win-plan-${String(size.width)}-${theme}`, false)
  // The panel's own read brings the texts: no read of their own, and nothing that asks AI.
  const panelReads = server.asked.filter(
    (one) => one === `GET /strategy-meeting/projects/${NORTHWIND}`,
  ).length
  const aiAsks = server.asked.filter((one) => AI_ASK.test(one))
  check(
    panelReads >= 1 && aiAsks.length === 0 && server.sent.length === 0,
    `${at}: the panel's read brings it all, and nothing asks AI (${String(panelReads)} panel reads, ${String(server.sent.length)} sent, asked AI: ${aiAsks.join(', ') || 'nothing'})`,
  )

  // Contoso Media, in Client relations: no Research report yet, and its handover note.
  await open(page, `?project=${CONTOSO_MEDIA}&tab=cr`)
  const contoso = page.getByRole('dialog', { name: 'Contoso Media' })
  await contoso.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  await pickTab(page, contoso, 'Win plan', touch)
  const research = contoso.getByRole('link', { name: 'Research this company' })
  await research.waitFor({ timeout: 10_000 })
  check(
    (await contoso.getByRole('heading', { name: 'No Research report yet.' }).count()) === 1 &&
      ((await research.getAttribute('href')) ?? '').startsWith('/research?company=Contoso+Media'),
    `${at}: "No Research report yet." with Research's button`,
  )
  const note = contoso.locator('[data-slot="handover-note"]')
  check(
    ((await note.textContent()) ?? '').includes('Written by AI when Jo handed it to Sam on 2 Dec.'),
    `${at}: the handover note says how and when it was written`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, handover note`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, handover note`)
  await shot(page, `key-projects-handover-${String(size.width)}-${theme}`, false)

  const edit = '[data-edit-handover]'
  if (touch) await page.locator(edit).tap()
  else await page.locator(edit).click()
  const form = contoso.locator('[data-slot="edit-handover"]')
  await form.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  check(
    await focusIs(page, 'textarea', "Who's who"),
    `${at}: Edit opens the note's three parts, with the focus on the first (${await focusedWords(page)})`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, editing the handover note`)
  if (touch) {
    checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, editing the handover note`)
  }
  await shot(page, `key-projects-handover-edit-${String(size.width)}-${theme}`, false)
  await page.keyboard.press('Escape')
  await form.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    (await contoso.count()) === 1 && (await focusIs(page, edit, 'Edit the handover note')),
    `${at}: Esc puts the note back, the panel stays, and the focus is on Edit (${await focusedWords(page)})`,
  )
  check(server.sent.length === 0, `${at}: nothing was sent (${String(server.sent.length)})`)
  await context.close()
}

/** Part 6's texts by keyboard alone, on a laptop: a row, the Win plan tab, and the handover note. */
async function checkTextsKeys(browser) {
  const at = "keyboard, 1440px, Part 6's texts"
  const { context, page, server } = await newPage(
    browser,
    LAPTOP,
    'light',
    textsList(),
    RUNS,
    null,
    textsOf,
  )
  await open(page, '?tab=cr')
  const row = `[data-row-id="${CONTOSO_MEDIA}"] [data-part="project"] button`
  check(await tabTo(page, row), `${at}: Tab reaches Contoso Media's row`)
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog', { name: 'Contoso Media' })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await pause(page, 600)

  // The tabs move by the arrow keys, as every tab row does.
  check(
    await tabTo(page, '[role="dialog"] [role="tab"]', 'Status', 60),
    `${at}: Tab reaches the panel's Status tab`,
  )
  // Win plan is the last of four tabs (PLAN-V40 choice 41): End goes there.
  await page.keyboard.press('End')
  await pause(page)
  check(
    (await panel.getByRole('tab', { name: 'Win plan' }).getAttribute('aria-selected')) === 'true' &&
      (await focusIs(page, '[role="tab"]', 'Win plan')),
    `${at}: End opens the Win plan tab (${await focusedWords(page)})`,
  )
  const edit = '[data-edit-handover]'
  check(
    await tabTo(page, edit, 'Edit the handover note', 20),
    `${at}: Tab goes on through Research's button to "Edit the handover note"`,
  )
  await page.keyboard.press('Enter')
  await pause(page)
  check(
    await focusIs(page, 'textarea', "Who's who"),
    `${at}: Enter opens the note's parts, with the focus on "Who's who" (${await focusedWords(page)})`,
  )
  await page.keyboard.press('End')
  await page.keyboard.type(' And their CFO.')
  check(
    await tabTo(page, '[data-slot="edit-handover"] button[type="submit"]', 'Save', 6),
    `${at}: Tab goes through the other two parts to Save`,
  )
  await page.keyboard.press('Enter')
  await panel.locator('[data-slot="edit-handover"]').waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  const puts = server.sent.filter(
    (one) =>
      one.method === 'PUT' && one.path === `/strategy-meeting/projects/${CONTOSO_MEDIA}/handover`,
  )
  check(puts.length === 1, `${at}: Save sends the note once (${String(puts.length)})`)
  check(
    ((await panel.locator('[data-slot="handover-note"]').textContent()) ?? '').includes(
      'And their CFO.',
    ) &&
      (await panel.locator('[data-slot="handover-note"] [data-slot="ai-made"]').textContent()) ===
        'Edited by you',
    `${at}: the saved note shows, "Edited by you"`,
  )
  check(
    await focusIs(page, edit, 'Edit the handover note'),
    `${at}: after Save the focus is back on Edit (${await focusedWords(page)})`,
  )

  // Edit again, and Esc: the panel stays. Esc again: the focus is back on the row.
  await page.keyboard.press('Enter')
  await pause(page)
  await page.keyboard.press('Escape')
  await pause(page)
  check(
    (await panel.count()) === 1 &&
      (await panel.locator('[data-slot="edit-handover"]').count()) === 0 &&
      (await focusIs(page, edit, 'Edit the handover note')),
    `${at}: Esc leaves the form, the panel stays, and the focus is back on Edit`,
  )
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, row),
    `${at}: Esc closes the panel and the focus goes back to the row (${await focusedWords(page)})`,
  )
  await context.close()
}

const SET_UP_SIZES = SIZES.filter((size) => [390, 1280, 1440].includes(size.width))

/**
 * Where Set up's buttons sit in the box that scrolls: how far their foot is from the box's bottom
 * edge (0 is flush), and whether the box scrolls at all.
 */
function footPlace(page) {
  return page.evaluate(() => {
    const foot = document.querySelector('[data-slot="set-up-actions"]')
    if (!foot) return null
    let box = foot.parentElement
    while (box && !['auto', 'scroll'].includes(getComputedStyle(box).overflowY)) {
      box = box.parentElement
    }
    if (!box) return null
    const outer = box.getBoundingClientRect()
    const inner = foot.getBoundingClientRect()
    const border = parseFloat(getComputedStyle(box).borderBottomWidth) || 0
    return {
      gap: outer.bottom - border - inner.bottom,
      top: inner.top - outer.top,
      scrolls: box.scrollHeight > box.clientHeight + 1,
    }
  })
}

/** Scrolls the box Set up's buttons sit in: to its middle, or to its end. */
function scrollSetUp(page, to) {
  return page.evaluate((where) => {
    let box = document.querySelector('[data-slot="set-up-actions"]')?.parentElement ?? null
    while (box && !['auto', 'scroll'].includes(getComputedStyle(box).overflowY)) {
      box = box.parentElement
    }
    if (!box) return
    box.scrollTop = where === 'end' ? box.scrollHeight : (box.scrollHeight - box.clientHeight) / 2
  }, to)
}

async function checkSetUpLong(browser, size, theme) {
  const at = `${String(size.width)}px ${theme}, Set up's long list`
  const touch = size.width < 1024
  const { context, page } = await newPage(browser, size, theme, fixtures.emptyList())
  // Later routes answer first: this one overrides the four suggested deals.
  await page.route('**/api/v1/strategy-meeting/projects/suggested', (route) =>
    route.fulfill({ status: 200, json: fixtures.manySuggestedDeals() }),
  )
  await open(page)
  await page.getByRole('button', { name: 'Set up Key projects' }).click()
  const box = page.getByRole('dialog', { name: 'Set up Key projects' })
  await box.getByRole('list', { name: 'Suggested deals' }).waitFor({ timeout: 15_000 })
  await pause(page)

  const heads = box.locator('[data-band] h3 button')
  const states = await heads.evaluateAll((all) =>
    all.map((one) => one.getAttribute('aria-expanded')),
  )
  check(
    states.join() === 'true,false,false',
    `${at}: three value bands, the first open (${states.join()})`,
  )
  const start = await footPlace(page)
  check(
    start !== null && start.gap >= -1 && start.top > 0,
    `${at}: the buttons are in view as it opens (${String(start?.gap.toFixed(1))}px from the foot)`,
  )
  fits(await measure(page, '[role="dialog"]'), at)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]', true), at)
  await shot(page, `set-up-long-${String(size.width)}-${theme}`, false)

  for (const head of await heads.all()) {
    if ((await head.getAttribute('aria-expanded')) === 'false') await head.click()
  }
  await pause(page)
  const opened = await footPlace(page)
  check(opened?.scrolls === true, `${at}: with every band open, the list scrolls`)
  check(
    opened !== null && near(opened.gap, 0),
    `${at}: the buttons stay at the foot while the list scrolls (${String(opened?.gap.toFixed(1))}px)`,
  )
  await scrollSetUp(page, 'middle')
  await pause(page, 200)
  const middle = await footPlace(page)
  check(
    middle !== null && near(middle.gap, 0),
    `${at}: halfway down, the buttons are still at the foot (${String(middle?.gap.toFixed(1))}px)`,
  )
  await shot(page, `set-up-long-open-${String(size.width)}-${theme}`, false)
  await scrollSetUp(page, 'end')
  await pause(page, 200)
  const end = await footPlace(page)
  check(
    end !== null && near(end.gap, 0),
    `${at}: at the end, nothing sits under the buttons (${String(end?.gap.toFixed(1))}px)`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, every band open`)

  await box.getByRole('checkbox', { name: 'Every deal of A$10M or more' }).click()
  await pause(page, 200)
  const foot = (await box.locator('[data-slot="set-up-actions"] p').textContent()) ?? ''
  check(
    foot === '9 of 12 deals ticked · A$43M',
    `${at}: a band's own tick changes the count at the foot ("${foot}")`,
  )
  await context.close()
}

// --- PLAN-V40 Part 6: Key projects, quicker to work --------------------------------------------

/** Part 6's sizes (PLAN-V40 "Screen sizes"): two laptops, a tablet and two phones. */
const QUICKER_SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]
const PHONE = { width: 390, height: 844 }

/** The list as the Run tick sees it: every row can be changed, so each card has its button. */
const quickerList = () =>
  listWith(fixtures.keyProjects(), (project) => ({ ...project, can_change: true }))

/** Jo Sample with every tick, signed in as the person the list's "Jo" is. */
const JO_RUNS = { ...RUNS, user: { ...RUNS.user, id: fixtures.JO.account_id } }

const cardOf = (id) => `[data-card-id="${id}"]`
const toastWith = (page, words) => page.locator('[data-sonner-toast]', { hasText: words })
const sentTo = (server, method, path) =>
  server.sent.filter((one) => one.method === method && one.path === path)
const searchOf = (page) => new URL(page.url()).searchParams

/** The header's and the toolbar's buttons: where Export and Add are. */
function topButtons(page) {
  return page.evaluate(() => {
    const controls = [...document.querySelectorAll('main button, main a[href]')]
    const sync = controls.findIndex((one) =>
      (one.textContent ?? '').trim().startsWith('Sync with HubSpot'),
    )
    const out = controls.findIndex((one) => one.matches('[data-slot="export-key-projects"]'))
    const list = document.querySelector('[data-slot="key-project-list"]')
    const add = list?.querySelector('[data-slot="add-to-key-projects-button"]')
    const search = list?.querySelector('input[type="search"]')
    // The list's first row: the sections start under the toolbar.
    const row = list?.querySelector('[data-row-id]')
    return {
      sync,
      out,
      add: Boolean(add),
      afterSearch: Boolean(
        add && search && search.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      overSections: Boolean(
        add && row && add.getBoundingClientRect().bottom <= row.getBoundingClientRect().top + 1,
      ),
    }
  })
}

/** Each card's name and its one button, and whether a button sits inside a button. */
function cardButtons(page) {
  return page.evaluate(() => ({
    cards: [...document.querySelectorAll('[data-slot="talk-card"]')].map((card) => ({
      name: card.querySelector('[data-card-name]')?.textContent?.trim() ?? '',
      fixes: [...card.querySelectorAll('[data-card-fix]')].map((fix) => fix.textContent.trim()),
    })),
    nested: document.querySelectorAll('[data-slot="talk-first"] :is(button, a) :is(button, a)')
      .length,
  }))
}

/** The panel's tabs: each one's name, and whether they share one row. */
function panelTabs(page) {
  return page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[data-slot="panel-tabs"] [role="tab"]')]
    const tops = tabs.map((tab) => tab.getBoundingClientRect().top)
    const row = document.querySelector('[data-slot="panel-tabs"]')
    return {
      names: tabs.map((tab) => (tab.getAttribute('aria-label') ?? tab.textContent ?? '').trim()),
      oneRow: tops.every((top) => Math.abs(top - (tops[0] ?? 0)) <= 1.5),
      // Nothing of the row is scrolled out of sight.
      whole: Boolean(row && row.scrollWidth <= row.clientWidth + 1),
    }
  })
}

async function pickPanelTab(page, panel, name, slot) {
  await panel.locator('[data-slot="panel-tabs"]').getByRole('tab', { name }).click()
  await panel.locator(slot).first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)
}

/** Part 6 at one size and theme: where each button is, the cards' forms, and the panel. */
async function checkQuicker(browser, size, theme) {
  const at = `${String(size.width)}px ${theme}, quicker to work`
  const touch = size.width < 1024
  const phone = size.width < 640
  const { context, page, server } = await newPage(browser, size, theme, quickerList(), JO_RUNS)
  await open(page)
  fits(await measure(page, MAIN), at)
  if (touch) checkTaps(await smallControls(page, MAIN), at)

  // The buttons at the top (choices 38 and 40).
  const top = await topButtons(page)
  check(
    top.sync >= 0 && top.out === top.sync + 1,
    `${at}: Export to Excel comes right after Sync with HubSpot (${String(top.sync)}, ${String(top.out)})`,
  )
  check(
    top.add && top.afterSearch && top.overSections,
    `${at}: Add to Key projects is beside the search, over the sections`,
  )

  // The cards' buttons (choice 45): one a card, by its first reason.
  const { cards, nested } = await cardButtons(page)
  const fixes = cards.map((card) => `${card.name}: ${card.fixes.join(' + ') || 'none'}`)
  check(
    JSON.stringify(fixes) ===
      JSON.stringify([
        'Northwind Traders: none',
        'Acme Software: Set a new date',
        'Contoso Media: Prep a call',
        'Northwind Freight: Add a next action',
      ]),
    `${at}: each card has its one button, and a date that moved twice has none (${fixes.join('; ')})`,
  )
  check(nested === 0, `${at}: no button sits inside a button on a card`)
  const prep = await page.locator(`${cardOf(CONTOSO_MEDIA)} [data-card-fix]`).getAttribute('href')
  check(
    prep === '/companies/7015?prep=1',
    `${at}: Prep a call goes to the company's call prep (${String(prep)})`,
  )

  // "Set a new date": a small form in its card.
  const acme = page.locator(cardOf(ACME_SOFTWARE))
  await acme.locator('[data-card-fix]').click()
  await acme.locator('[data-slot="card-form"]').waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, 'input[type="date"]', 'New Strategy by'),
    `${at}: Set a new date opens its form, with the focus on "New Strategy by" (${await focusedWords(page)})`,
  )
  check(
    await inside(page, `${cardOf(ACME_SOFTWARE)} [data-slot="card-form"]`, cardOf(ACME_SOFTWARE)),
    `${at}: the date's form fits its card`,
  )
  fits(await measure(page, '[data-slot="talk-first"]'), `${at}, the date's form`)
  if (touch) {
    checkTaps(await smallControls(page, '[data-slot="talk-first"]'), `${at}, the date's form`)
  }
  await page.locator(cardOf(ACME_SOFTWARE)).scrollIntoViewIfNeeded()
  await shot(page, `quicker-date-form-${String(size.width)}-${theme}`, false)
  await acme.getByRole('button', { name: 'Cancel' }).click()
  await pause(page)
  check(
    (await acme.locator('[data-slot="card-form"]').count()) === 0 &&
      (await focusIs(page, '[data-card-fix]', 'Set a new date')),
    `${at}: Cancel closes the form, and the focus is back on its button (${await focusedWords(page)})`,
  )

  // "Add a next action": what, by when and who, with the project's rep to start.
  const freight = page.locator(cardOf(NORTHWIND_FREIGHT))
  await freight.locator('[data-card-fix]').click()
  await freight.locator('[data-slot="card-form"]').waitFor({ timeout: 10_000 })
  await pause(page)
  const who = ((await freight.getByRole('combobox').textContent()) ?? '').trim()
  check(
    (await focusIs(page, 'input', 'What')) && who === 'Kim Sample',
    `${at}: Add a next action opens on "What", with the project's rep as Who (${who})`,
  )
  check(
    await inside(
      page,
      `${cardOf(NORTHWIND_FREIGHT)} [data-slot="card-form"]`,
      cardOf(NORTHWIND_FREIGHT),
    ),
    `${at}: the next action's form fits its card`,
  )
  fits(await measure(page, '[data-slot="talk-first"]'), `${at}, the next action's form`)
  if (touch) {
    checkTaps(
      await smallControls(page, '[data-slot="talk-first"]'),
      `${at}, the next action's form`,
    )
  }
  await page.locator(cardOf(NORTHWIND_FREIGHT)).scrollIntoViewIfNeeded()
  await shot(page, `quicker-next-action-form-${String(size.width)}-${theme}`, false)
  await page.keyboard.press('Escape')
  await pause(page)
  check(
    (await freight.locator('[data-slot="card-form"]').count()) === 0 &&
      (await focusIs(page, '[data-card-fix]', 'Add a next action')) &&
      searchOf(page).get('project') === null,
    `${at}: Esc closes the form and opens nothing, with the focus back on its button`,
  )

  // The panel (choices 39, 41 and 42): from the company's name on a card.
  await page.locator(`${cardOf(NORTHWIND)} [data-card-name]`).click()
  const panel = page.getByRole('dialog', { name: 'Northwind Traders' })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await page.waitForTimeout(600)
  const tabs = await panelTabs(page)
  check(
    JSON.stringify(tabs.names) ===
      JSON.stringify(['Status', 'Actions 3', 'Meetings 2', 'Win plan']),
    `${at}: the panel has Status, Actions 3, Meetings 2 and Win plan (${tabs.names.join(', ')})`,
  )
  check(tabs.oneRow && tabs.whole, `${at}: the four tabs are on one row, all in sight`)
  const place = ((await panel.locator('[data-slot="panel-place"]').textContent()) ?? '').trim()
  check(
    place === '1 of 18' &&
      (await panel
        .getByRole('button', { name: 'Previous project' })
        .getAttribute('aria-disabled')) === 'true',
    `${at}: the panel says "1 of 18", with Previous off at the list's start (${place})`,
  )
  check(
    (await panel.locator('[data-slot="panel-changes"] [data-edit-project]').count()) === 1 &&
      (await panel.locator('[data-slot="panel-changes"] [data-slot="take-off-button"]').count()) ===
        1,
    `${at}: "Take it off the list" is beside Edit, at the panel's top`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, panel`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, panel`)

  await pickPanelTab(page, panel, 'Actions', '[data-slot="project-actions"]')
  check(
    searchOf(page).get('panel') === 'actions' &&
      (await panel.locator('[data-action-row]').count()) === 3,
    `${at}: the Actions tab lists the project's 3 actions, and is kept in the address`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, the Actions tab`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, the Actions tab`)
  await shot(page, `quicker-panel-actions-${String(size.width)}-${theme}`, false)

  await pickPanelTab(page, panel, 'Meetings', '[data-slot="project-meeting"]')
  check(
    searchOf(page).get('panel') === 'meetings' &&
      (await panel.locator('[data-slot="project-meeting"]').count()) === 2,
    `${at}: the Meetings tab lists the project's 2 meetings, and is kept in the address`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, the Meetings tab`)
  if (touch) checkTaps(await smallControls(page, '[role="dialog"]'), `${at}, the Meetings tab`)
  await shot(page, `quicker-panel-meetings-${String(size.width)}-${theme}`, false)

  // Next: the next project on the list, on the tab the panel is on.
  await panel.getByRole('button', { name: 'Next project' }).click()
  const next = page.getByRole('dialog', { name: 'Sample Legal' })
  await next.locator('[data-slot="project-meeting"]').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)
  const nextPlace = ((await next.locator('[data-slot="panel-place"]').textContent()) ?? '').trim()
  check(
    nextPlace === '2 of 18' &&
      searchOf(page).get('project') === SAMPLE_LEGAL &&
      searchOf(page).get('panel') === 'meetings',
    `${at}: Next opens the next project, "2 of 18", on the same tab (${nextPlace})`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, after Next`)

  if (phone) {
    // On a phone the panel is a sheet: Back closes it, after a tab change and a step, and no
    // panel is left under it.
    await page.goBack()
    await next.waitFor({ state: 'detached', timeout: 10_000 })
    await pause(page)
    check(
      searchOf(page).get('project') === null &&
        (await page.locator('h1', { hasText: 'Key projects' }).count()) === 1,
      `${at}: Back closes the sheet, and the page stays on Key projects (${page.url()})`,
    )
    await page.goBack()
    await pause(page, 600)
    check(
      (await page.getByRole('dialog').count()) === 0 && searchOf(page).get('project') === null,
      `${at}: Back again opens no panel: none was left under the sheet (${page.url()})`,
    )
  } else {
    await page.keyboard.press('Escape')
    await next.waitFor({ state: 'detached', timeout: 10_000 })
    await pause(page)
    check(
      searchOf(page).get('project') === null && searchOf(page).get('panel') === null,
      `${at}: Esc closes the panel, and the tab leaves the address with it`,
    )
  }
  check(server.sent.length === 0, `${at}: nothing was changed (${String(server.sent.length)})`)
  await context.close()
}

/** A card's save, by doing it: the hold, Undo with the mouse, then the save and what follows. */
async function checkCardSave(browser, size) {
  const at = `${String(size.width)}px, a card's save`
  const { context, page, server } = await newPage(browser, size, 'light', quickerList(), JO_RUNS)
  await open(page)
  const acme = page.locator(cardOf(ACME_SOFTWARE))
  await acme.locator('[data-card-fix]').click()
  await acme.getByLabel('New Strategy by').fill('2027-01-15')
  await acme.getByRole('button', { name: 'Save' }).click()
  const hold = toastWith(page, 'Acme Software: Strategy by will be 15 Jan 2027.')
  await hold.waitFor({ timeout: 10_000 })
  const waiting = ((await acme.locator('[data-slot="card-wait"]').textContent()) ?? '').trim()
  check(
    waiting === 'New Strategy by: 15 Jan 2027. Saving…' &&
      (await acme.locator('[data-slot="card-form"], [data-card-fix]').count()) === 0,
    `${at}: the form closes and the card says it waits (${waiting})`,
  )
  check(
    sentTo(server, 'POST', '/strategy-meeting/updates/preview').length === 1 &&
      sentTo(server, 'POST', '/strategy-meeting/updates/save').length === 0,
    `${at}: the check ran, and nothing is saved in the 5 seconds`,
  )
  fits(await measure(page, MAIN), `${at}, in the hold`)
  // The message has come in: it is whole on the screen, and nothing covers it or its Undo (on a
  // phone it sits above the Menu).
  await page.waitForTimeout(700)
  const message = await hold.evaluate((toast) => {
    const rect = toast.getBoundingClientRect()
    const free = (element) => {
      const box = element?.getBoundingClientRect()
      if (!box) return false
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return top !== null && toast.contains(top)
    }
    return {
      inside:
        rect.left >= -0.5 &&
        rect.top >= -0.5 &&
        rect.right <= document.documentElement.clientWidth + 0.5 &&
        rect.bottom <= window.innerHeight + 0.5,
      words: free(toast.querySelector('[data-title]')),
      undo: free(toast.querySelector('[data-button]')),
    }
  })
  check(
    message.inside && message.words && message.undo,
    `${at}: the hold's message is whole on the screen, with nothing over it or its Undo`,
  )
  await shot(page, `quicker-card-hold-${String(size.width)}`, false)

  // Undo, with the mouse (a tap on a phone): the form is back with the date.
  await hold.getByRole('button', { name: 'Undo' }).click()
  const again = acme.getByLabel('New Strategy by')
  await again.waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    (await again.inputValue()) === '2027-01-15' && (await focusIs(page, 'input[type="date"]')),
    `${at}: Undo opens the form again with the date, and the focus in it (${await focusedWords(page)})`,
  )
  await page.waitForTimeout(5600)
  const cardChecks = sentTo(server, 'POST', '/strategy-meeting/updates/preview')
  check(
    server.sent.length === 1 &&
      JSON.stringify(cardChecks[0]?.body) ===
        JSON.stringify({
          items: [{ project_id: ACME_SOFTWARE }],
          only: ['strategy_on'],
          value: { strategy_on: '2027-01-15' },
        }),
    `${at}: after Undo nothing more goes: only the check, which carried the value (${JSON.stringify(server.sent.map((one) => `${one.method} ${one.path}`))})`,
  )

  // Save again: 5 seconds, then that one field goes, once.
  await acme.getByRole('button', { name: 'Save' }).click()
  await hold.waitFor({ timeout: 10_000 })
  const saved = toastWith(
    page,
    'Acme Software: Strategy by is now 15 Jan 2027. Saved in Contour HQ.',
  )
  await saved.waitFor({ timeout: 12_000 })
  const saves = sentTo(server, 'POST', '/strategy-meeting/updates/save')
  check(
    saves.length === 1 &&
      JSON.stringify(saves[0].body) ===
        JSON.stringify({
          items: [{ project_id: ACME_SOFTWARE, card_check: 'check-2' }],
          only: ['strategy_on'],
        }),
    `${at}: the save goes once, with its check's seal only, and the message says where it landed (${JSON.stringify(saves[0]?.body)})`,
  )
  // The list read again: the row has the new date, and the card shows its next reason.
  await acme.locator('[data-card-fix]', { hasText: 'Open the action' }).waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    (await page
      .locator(`[data-row-id="${ACME_SOFTWARE}"] [data-part="dates"] time[datetime="2027-01-15"]`)
      .count()) > 0,
    `${at}: the row shows the new date once the list reads again`,
  )
  const reasons = ((await acme.textContent()) ?? '').replace(/\s+/g, ' ')
  check(
    reasons.includes('Its next action is 10 days late.') && !reasons.includes('passed'),
    `${at}: the card shows its next reason, with "Open the action"`,
  )
  fits(await measure(page, MAIN), `${at}, after the save`)
  await shot(page, `quicker-card-saved-${String(size.width)}`, false)

  // "Open the action": that project's panel, on its Actions tab, on this page.
  await acme.locator('[data-card-fix]').click()
  const panel = page.getByRole('dialog', { name: 'Acme Software' })
  const actionsTab = panel.getByRole('tab', { name: /^Actions/ })
  await actionsTab.waitFor({ timeout: 15_000 })
  await pause(page)
  check(
    new URL(page.url()).pathname === '/strategy-meeting' &&
      searchOf(page).get('project') === ACME_SOFTWARE &&
      searchOf(page).get('panel') === 'actions' &&
      (await actionsTab.getAttribute('aria-selected')) === 'true',
    `${at}: Open the action opens the project's panel on its Actions tab (${page.url()})`,
  )
  await context.close()
}

/** "Take it off the list" and its Undo, with the mouse. */
async function checkTakeOff(browser) {
  const at = '1440px, take it off the list'
  const { context, page, server } = await newPage(browser, LAPTOP, 'light', quickerList(), JO_RUNS)
  await open(page)
  const row = `[data-row-id="${SAMPLE_LEGAL}"]`
  await page.locator(`${row} [data-part="project"] button`).first().click()
  const panel = page.getByRole('dialog', { name: 'Sample Legal' })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await panel.locator('[data-slot="take-off-button"]').click()
  await panel.waitFor({ state: 'detached', timeout: 10_000 })
  const off = toastWith(page, 'Sample Legal is off the list.')
  await off.waitFor({ timeout: 10_000 })
  await page.locator(row).waitFor({ state: 'detached', timeout: 10_000 })
  check(
    sentTo(server, 'DELETE', `/strategy-meeting/projects/${SAMPLE_LEGAL}`).length === 1 &&
      searchOf(page).get('project') === null,
    `${at}: the project leaves the list at once, the panel closes, and the message has Undo`,
  )
  await off.getByRole('button', { name: 'Undo' }).click()
  await toastWith(page, 'Sample Legal is back on the list.').waitFor({ timeout: 10_000 })
  await page.locator(row).waitFor({ timeout: 10_000 })
  const restores = sentTo(server, 'POST', `/strategy-meeting/projects/${SAMPLE_LEGAL}/restore`)
  const tookOff = allOf(quickerList()).find((item) => item.id === SAMPLE_LEGAL)
  check(
    restores.length === 1 &&
      restores[0].body?.version === (tookOff?.version ?? 0) + 1 &&
      sentTo(server, 'POST', '/strategy-meeting/projects').length === 0,
    `${at}: Undo puts the same row back once, by the take off's version, and its row is back (${JSON.stringify(restores[0]?.body)})`,
  )
  await context.close()
}

/** An add's Undo, on the message, with the mouse, while the Add pop-up is open over the page. */
async function checkAddUndo(browser, size) {
  const at = `${String(size.width)}px, an add's Undo`
  const { context, page, server } = await newPage(browser, size, 'light', quickerList(), JO_RUNS)
  await open(page)
  await page.locator('[data-slot="add-to-key-projects-button"]').click()
  const box = page.getByRole('dialog', { name: 'Add to Key projects' })
  await box.waitFor({ timeout: 15_000 })
  await box.getByRole('searchbox').fill('north')
  await box.getByRole('list').waitFor({ timeout: 10_000 })
  await pause(page, 500)
  await box.locator('li button', { hasText: /^Add$/ }).first().click()
  const on = page.locator('[data-sonner-toast]', { hasText: 'is on Key projects.' })
  await on.waitFor({ timeout: 10_000 })
  await pause(page)
  // The message's Undo takes the click, though the pop-up is open over the page.
  await on.getByRole('button', { name: 'Undo' }).click()
  await page.waitForTimeout(800)
  const offs = server.sent.filter(
    (one) => one.method === 'DELETE' && one.path.startsWith('/strategy-meeting/projects/'),
  )
  check(
    offs.length === 1 && (await box.count()) === 1 && (await box.isVisible()),
    `${at}: the message's Undo works with the mouse, and the pop-up stays open (${String(offs.length)} taken off)`,
  )
  check(
    (await box.locator('li button', { hasText: /^Add$/ }).count()) >= 1 &&
      (await box
        .getByRole('status')
        .filter({ hasText: /^Added$/ })
        .count()) === 0,
    `${at}: the deal's row offers Add again`,
  )
  fits(await measure(page, '[role="dialog"]'), `${at}, the pop-up`)
  await context.close()
}

/** Part 6 by keyboard alone, on a laptop: a card's save, and the panel's tabs and steps. */
async function checkQuickerKeys(browser) {
  const at = 'keyboard, 1440px, quicker to work'
  const { context, page, server } = await newPage(browser, LAPTOP, 'light', quickerList(), JO_RUNS)
  await open(page)

  // A card's button, its form, Save, Esc as Undo, then Save again.
  const fix = `${cardOf(ACME_SOFTWARE)} [data-card-fix]`
  check(await tabTo(page, fix, 'Set a new date'), `${at}: Tab reaches Acme's "Set a new date"`)
  await page.keyboard.press('Enter')
  await pause(page)
  check(
    await focusIs(page, 'input[type="date"]', 'New Strategy by'),
    `${at}: Enter opens the form, with the focus on the date (${await focusedWords(page)})`,
  )
  // The date goes in as the box takes it (its keys follow the computer's own date order).
  await page.locator(`${cardOf(ACME_SOFTWARE)} input[type="date"]`).fill('2027-01-15')
  await page.keyboard.press('Enter')
  const hold = toastWith(page, 'Acme Software: Strategy by will be 15 Jan 2027.')
  await hold.waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    await focusIs(page, '[data-card-name]', 'Acme Software'),
    `${at}: Enter starts the hold, and the focus is on the card's name (${await focusedWords(page)})`,
  )
  await page.keyboard.press('Escape')
  await page.locator(`${cardOf(ACME_SOFTWARE)} input[type="date"]`).waitFor({ timeout: 10_000 })
  await pause(page)
  check(
    (await focusIs(page, 'input[type="date"]')) && searchOf(page).get('project') === null,
    `${at}: Esc is Undo: the form is back with the focus in it, and no panel opened`,
  )
  await page.keyboard.press('Enter')
  await toastWith(
    page,
    'Acme Software: Strategy by is now 15 Jan 2027. Saved in Contour HQ.',
  ).waitFor({ timeout: 12_000 })
  check(
    sentTo(server, 'POST', '/strategy-meeting/updates/save').length === 1,
    `${at}: Enter saves it, once, after the 5 seconds`,
  )

  // The panel: its tabs with the arrow keys, then Next and Previous.
  const row = `[data-row-id="${NORTHWIND}"] [data-part="project"] button`
  check(await tabTo(page, row), `${at}: Tab reaches Northwind Traders' row`)
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog', { name: 'Northwind Traders' })
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await pause(page, 600)
  check(
    await tabTo(page, '[role="dialog"] [role="tab"]', 'Status', 60),
    `${at}: Tab reaches the panel's tabs`,
  )
  // A tab with a count is named with it ("Actions 3"); the other two by their words.
  const selected = () =>
    page.evaluate(() => {
      const tab = document.querySelector(
        '[data-slot="panel-tabs"] [role="tab"][aria-selected="true"]',
      )
      return (tab?.getAttribute('aria-label') ?? tab?.textContent ?? '').trim()
    })
  await page.keyboard.press('ArrowRight')
  await pause(page)
  const second = await selected()
  await page.keyboard.press('ArrowRight')
  await pause(page)
  const third = await selected()
  const address = searchOf(page).get('panel')
  await page.keyboard.press('End')
  await pause(page)
  const last = await selected()
  await page.keyboard.press('Home')
  await pause(page)
  check(
    second === 'Actions 3' &&
      third === 'Meetings 2' &&
      address === 'meetings' &&
      last === 'Win plan' &&
      (await selected()) === 'Status' &&
      searchOf(page).get('panel') === null,
    `${at}: the arrow keys, End and Home move through the four tabs, kept in the address (${[second, third, last].join(', ')})`,
  )
  const nextButton = '[data-slot="panel-steps"] button'
  check(await tabTo(page, nextButton, 'Next project', 60), `${at}: Tab reaches "Next project"`)
  await page.keyboard.press('Enter')
  const next = page.getByRole('dialog', { name: 'Sample Legal' })
  await next.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await pause(page)
  check(
    (await focusIs(page, nextButton, 'Next project')) &&
      ((await next.locator('[data-slot="panel-place"]').textContent()) ?? '').trim() === '2 of 18',
    `${at}: Enter steps to the next project, and the focus stays on Next (${await focusedWords(page)})`,
  )
  await page.keyboard.press('Shift+Tab')
  check(
    await focusIs(page, nextButton, 'Previous project'),
    `${at}: Shift+Tab goes to "Previous project"`,
  )
  await page.keyboard.press('Enter')
  await panel.getByRole('tab', { name: 'Status' }).waitFor({ timeout: 15_000 })
  await pause(page)
  check(
    ((await panel.locator('[data-slot="panel-place"]').textContent()) ?? '').trim() === '1 of 18',
    `${at}: Enter steps back to the first project`,
  )
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached', timeout: 10_000 })
  await pause(page)
  check(
    searchOf(page).get('project') === null,
    `${at}: Esc closes the panel (${await focusedWords(page)})`,
  )
  await context.close()
}

/** Runs one part, so a part that stops early fails on its own and the others still run. */
async function part(name, run) {
  if (ONLY && !name.includes(ONLY)) return
  try {
    await run()
  } catch (error) {
    const words = error instanceof Error ? error.message.split('\n')[0] : String(error)
    check(false, `${name} stopped: ${words}`)
  }
}

const browser = await chromium.launch()
try {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      await part(`${String(size.width)}px ${theme}`, () => checkSize(browser, size, theme))
    }
    for (const size of PART_SIX_SIZES) {
      await part(`${String(size.width)}px ${theme}, Part 6`, () =>
        checkPartSix(browser, size, theme),
      )
    }
    for (const size of TEXT_SIZES) {
      await part(`${String(size.width)}px ${theme}, Part 6's texts`, () =>
        checkTexts(browser, size, theme),
      )
    }
    for (const size of SET_UP_SIZES) {
      await part(`${String(size.width)}px ${theme}, Set up's long list`, () =>
        checkSetUpLong(browser, size, theme),
      )
    }
    for (const size of QUICKER_SIZES) {
      await part(`${String(size.width)}px ${theme}, quicker to work`, () =>
        checkQuicker(browser, size, theme),
      )
    }
  }
  for (const size of [LAPTOP, PHONE]) {
    await part(`${String(size.width)}px, quicker to work, a card's save`, () =>
      checkCardSave(browser, size),
    )
    await part(`${String(size.width)}px, quicker to work, an add's Undo`, () =>
      checkAddUndo(browser, size),
    )
  }
  await part('quicker to work, take it off the list', () => checkTakeOff(browser))
  await part('keyboard, quicker to work', () => checkQuickerKeys(browser))
  await part('keyboard', () => checkKeyboard(browser))
  await part('keyboard, Part 6', () => checkPartSixKeys(browser))
  await part("keyboard, Part 6's texts", () => checkTextsKeys(browser))
  await part('60 projects', () => checkSixty(browser))
  await part('Join tick', () => checkJoinAndExport(browser))
  await part('Viewer, Part 6', () => checkViewer(browser))
} finally {
  await browser.close()
  await server.close()
  await source.close()
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
