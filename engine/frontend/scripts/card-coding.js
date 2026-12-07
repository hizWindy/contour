/**
 * PLAN-V35 T3-4's browser check: Card coding, on a laptop and on a phone, in light and in dark.
 *
 *   node scripts/card-coding.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/card-coding.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on port 5271 (no backend: every API call is answered here, by a
 * small stand-in for Card coding that keeps its statements, lines and exports in memory), on
 * Monday 7 December 2026, 10:00 am Melbourne time, opens Finance in Chromium, and checks:
 *
 * 1. on a laptop (1440 by 900), as Pat Sample, with the Card coding tick, by keyboard only, from
 *    an account list and no statement: Enter on "Load the card statement" opens a 576px panel; a
 *    CSV file shows what it would load; two fast Enters on "Load 7 lines" load once; the address
 *    gets the month; the month says its due day; "Suggest codes" shows the AI at work and the
 *    lines fill in; "Confirm 4 codes" confirms the sure ones in one request; an answer codes the
 *    question; a line opens in a panel with the list beside it, and Esc gives the focus back to
 *    its row; two fast Enters on "Export for Xero" make one export and one download; the lines
 *    lock; "Undo export" asks first, then unlocks them, and the focus goes to the Exports box;
 *    Delete asks first, then the statement goes and the focus stays on the page. The focus
 *    never falls to the top of the page (PLAN-V35 T3-6): after "Suggest codes" it is on the
 *    statement's row, after a notice's Undo on the line's row or the Exports box, after "Save
 *    the note" on the note, after an export on the Exports box, and Esc or "Keep it" in "Undo
 *    this export?" and "Delete this statement?" give it back to the button that asked;
 * 2. on a phone (390 by 844, a finger): the page fits with every control at least 44px each way
 *    (a one-digit count's link too), and a line's description has most of its row's width;
 *    a tap on "To code" puts the filter in the address; a line opens as a sheet from the bottom,
 *    and a receipt photo is sent once; "Load the card statement" opens as a sheet from the
 *    bottom, and a new bank's file asks which column is which;
 * 3. a Viewer with the tick, on a phone: the lines show, and nothing that changes them;
 * 4. Reporting's Card coding report at both sizes: it fits, and each card, bar and row opens the
 *    Card coding page with its filter;
 * 5. the same pages in dark: they fit, the page is dark, and the filters don't move while the
 *    month's statements and exports load.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: an API call it doesn't know gets a 404 here, and the dev server's own `/api` proxy
 * points at a closed port while it runs. The made-up lines are the tests' own
 * (`src/apps/finance/card/fixtures.ts`).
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
const PORT = Number(process.env.PORT ?? '5271')
const LAPTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
/** The side panel's width from a tablet up (DESIGN.md "List and detail"). */
const PANEL_WIDTH = 576
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
const NOW = new Date('2026-12-07T10:00:00+11:00')
const TODAY = '2026-12-07'
const MONTH = '2026-11'
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }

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
  server: { host: '127.0.0.1', port: PORT, strictPort: true },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? `http://127.0.0.1:${PORT.toString()}/`

// The tests' own made-up lines, accounts and report, read through Vite.
const card = await server.ssrLoadModule('/src/apps/finance/card/fixtures.ts')
const reportFixtures = await server.ssrLoadModule('/src/apps/dashboards/card-coding-fixtures.ts')
const reportList = await server.ssrLoadModule('/src/apps/dashboards/fixtures.ts')

// --- A small stand-in for Card coding ------------------------------------------------------------

const PAT = { id: '22222222-3333-4444-5555-666666666666', name: 'Pat Sample' }

function me(role, features) {
  return {
    auth_required: true,
    user: {
      id: PAT.id,
      email: 'sample@example.test',
      username: 'sample',
      name: PAT.name,
      position: null,
      role,
      apps: [...new Set(features.map((feature) => feature.split('.')[0]))],
      features,
    },
    session: null,
    platform_admin_name: 'Al Sample',
    first_sign_in: false,
    open_apps: ['finance', 'dashboards'],
  }
}

const CODER = ['finance.card_coding', 'dashboards.card_coding']
const STATUS_WORDS = { to_code: 'To code', coded: 'Coded', exported: 'Exported' }
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const monthLabel = (month) =>
  `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
const cents = (amount) => Math.round(Number(amount) * 100)
const dollars = (total) => (total / 100).toFixed(2)

/** The given working day (Monday to Friday) of the month after `month`. */
function dueOn(month, workingDay) {
  const day = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1))
  let left = workingDay
  for (;;) {
    const weekDay = day.getUTCDay()
    if (weekDay !== 0 && weekDay !== 6) left -= 1
    if (left <= 0) return day.toISOString().slice(0, 10)
    day.setUTCDate(day.getUTCDate() + 1)
  }
}

/** The seven lines a bank's file holds: two get their merchant's last code, the rest wait. */
function fileLines() {
  return [
    card.line(),
    card.cafe({ suggestion: null }),
    card.hardware(),
    card.software({
      status: 'to_code',
      account: null,
      coded_by: null,
      coded_at: null,
      receipt: null,
    }),
    card.fuel({ suggestion: null }),
    card.refund(),
    card.parking({
      status: 'to_code',
      account: null,
      coded_by: null,
      coded_at: null,
      export_id: null,
      suggestion: card.line().suggestion,
    }),
  ]
}

/** What "Suggest codes" brings: a question for the cafe, a sure code for the fuel and the software. */
function suggestions() {
  return {
    [card.CAFE_ID]: card.cafe().suggestion,
    [card.FUEL_ID]: card.fuel().suggestion,
    [card.SOFTWARE_ID]: {
      kind: 'sure',
      by: 'ai',
      account: card.SOFTWARE,
      question: null,
      answers: [],
    },
  }
}

/** A month in every step, for the phone and for dark. */
function mixedLines() {
  return [
    card.line(),
    card.cafe(),
    card.hardware(),
    card.software(),
    card.fuel(),
    card.refund(),
    card.parking({ export_id: 'eeeeeeee-0000-4000-8000-000000000001' }),
  ]
}

/** The parts of a multipart body: its text fields, and its file (name, type and bytes). */
function readForm(request) {
  const body = request.postDataBuffer() ?? Buffer.alloc(0)
  const type = request.headers()['content-type'] ?? ''
  const boundary = /boundary=(.+)$/.exec(type)?.[1] ?? ''
  const fields = {}
  let file = null
  if (!boundary) return { fields, file }
  const mark = Buffer.from(`--${boundary}`)
  let at = body.indexOf(mark)
  while (at !== -1) {
    const next = body.indexOf(mark, at + mark.length)
    if (next === -1) break
    const part = body.subarray(at + mark.length + 2, next - 2)
    const split = part.indexOf('\r\n\r\n')
    if (split !== -1) {
      const head = part.subarray(0, split).toString('utf8')
      const value = part.subarray(split + 4)
      const name = /name="([^"]+)"/.exec(head)?.[1] ?? ''
      const filename = /filename="([^"]*)"/.exec(head)?.[1]
      if (filename !== undefined) {
        file = {
          name: filename,
          type: /content-type:\s*(\S+)/i.exec(head)?.[1] ?? '',
          bytes: Buffer.from(value),
        }
      } else {
        fields[name] = value.toString('utf8')
      }
    }
    at = next
  }
  return { fields, file }
}

/**
 * Card coding, for one person: what it keeps in memory, and every change it was asked for
 * (`sent`). `canCode` is the Card coding tick on someone who isn't a Viewer.
 */
function finance(account, start, canCode) {
  const sent = []
  const state = {
    lines: start.map((line) => ({ ...line })),
    statements: start.length > 0 ? [{ id: card.STATEMENT_ID, month: MONTH, suggest: null }] : [],
    exports: [],
    receipts: new Map(),
    /** How many times the statements were read while the suggestions run. */
    polls: 0,
  }
  if (start.some((line) => line.status === 'exported')) {
    const locked = start.filter((line) => line.status === 'exported')
    state.exports.push(exportOf(locked[0].export_id, 'xero', locked))
  }
  let made = 0

  function exportOf(id, layout, lines) {
    return {
      id,
      month: `${MONTH}-01`,
      month_label: monthLabel(MONTH),
      layout,
      line_count: lines.length,
      total: dollars(lines.reduce((sum, line) => sum + cents(line.amount), 0)),
      made_at: NOW.toISOString(),
      made_by: PAT,
      file_name: `card-coding-${MONTH}-${layout}.csv`,
      url: `/api/v1/finance/card/exports/${id}/file`,
    }
  }

  const out = (line) => {
    const actions = []
    if (canCode) {
      if (line.status !== 'exported') actions.push('code')
      if (line.status === 'to_code' && line.suggestion?.kind === 'sure') actions.push('confirm')
      if (line.status === 'coded') actions.push('uncode')
      actions.push('receipt')
    }
    return {
      ...line,
      status_word: STATUS_WORDS[line.status],
      missing_receipt: !line.refund && line.receipt === null,
      actions,
    }
  }
  const countsOf = (lines) => ({
    to_code: lines.filter((line) => line.status === 'to_code').length,
    coded: lines.filter((line) => line.status === 'coded').length,
    exported: lines.filter((line) => line.status === 'exported').length,
  })
  const statsOf = (lines) => {
    const counts = countsOf(lines)
    const done = lines.length > 0 && counts.exported === lines.length
    const due = dueOn(MONTH, card.FORM.export_working_day)
    return {
      counts,
      done,
      due_on: due,
      overdue: !done && TODAY > due,
      missing_receipts: lines.filter((line) => out(line).missing_receipt).length,
      total: dollars(lines.reduce((sum, line) => sum + cents(line.amount), 0)),
      month: `${MONTH}-01`,
      month_label: monthLabel(MONTH),
    }
  }
  const statementOut = (seed) => {
    const lines = state.lines.filter((line) => line.statement_id === seed.id)
    const stats = statsOf(lines)
    return {
      ...stats,
      id: seed.id,
      label: `${monthLabel(seed.month)} card statement`,
      line_count: lines.length,
      loaded_at: NOW.toISOString(),
      loaded_by: PAT,
      exported_at: stats.done ? NOW.toISOString() : null,
      export_layout: stats.done ? 'xero' : null,
      can_delete: canCode && stats.counts.exported === 0,
      suggest: seed.suggest ?? { status: 'none', note: null, started_at: null, finished_at: null },
    }
  }
  const save = (next) => {
    const saved = { ...next, version: next.version + 1 }
    state.lines = state.lines.map((line) => (line.id === saved.id ? saved : line))
    return out(saved)
  }
  const batch = (refs, step) => {
    const done = []
    const skipped = []
    for (const ref of refs) {
      const line = state.lines.find((one) => one.id === ref.id)
      const result = !line
        ? 'not_found'
        : line.status === 'exported'
          ? 'exported'
          : line.version !== ref.version
            ? 'changed'
            : step(line)
      if (typeof result === 'string') skipped.push({ id: ref.id, reason: result, detail: '' })
      else done.push(save(result))
    }
    return { done, skipped }
  }
  const linesOut = (query) => {
    const statuses = query.getAll('status')
    const text = (query.get('q') ?? '').toLowerCase()
    const matches = state.lines.map(out).filter((line) => {
      const month = query.get('month')
      if (month && !line.month.startsWith(month)) return false
      const statement = query.get('statement')
      if (statement && line.statement_id !== statement) return false
      if (statuses.length > 0 && !statuses.includes(line.status)) return false
      const account = query.get('account')
      if (account && line.account?.code !== account) return false
      const holder = query.get('card_holder')
      if (holder && line.card_holder !== holder) return false
      const suggestion = query.get('suggestion')
      if (suggestion === 'none' && (line.status !== 'to_code' || line.suggestion)) return false
      if (
        (suggestion === 'sure' || suggestion === 'question') &&
        (line.status !== 'to_code' || line.suggestion?.kind !== suggestion)
      ) {
        return false
      }
      const receipt = query.get('receipt')
      if (receipt === 'missing' && !line.missing_receipt) return false
      if (receipt === 'attached' && line.receipt === null) return false
      return text === '' || line.description.toLowerCase().includes(text)
    })
    const sort = query.get('sort') ?? 'oldest'
    const sorted = matches.toSorted((one, two) =>
      sort === 'biggest'
        ? Math.abs(cents(two.amount)) - Math.abs(cents(one.amount))
        : sort === 'newest'
          ? two.spent_on.localeCompare(one.spent_on) || two.row - one.row
          : one.spent_on.localeCompare(two.spent_on) || one.row - two.row,
    )
    const limit = Number(query.get('limit') ?? '50')
    const offset = Number(query.get('offset') ?? '0')
    return {
      items: sorted.slice(offset, offset + limit),
      total: sorted.length,
      limit,
      offset,
      counts: countsOf(sorted),
      amount_total: dollars(sorted.reduce((sum, line) => sum + cents(line.amount), 0)),
      confirmable: sorted.filter((line) => line.actions.includes('confirm')).length,
      card_holders: [
        ...new Set(sorted.flatMap((line) => (line.card_holder ? [line.card_holder] : []))),
      ].toSorted(),
      can_code: canCode,
    }
  }

  const answer = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const query = url.searchParams
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    const problem = (status, code, title, detail) =>
      route.fulfill({
        status,
        json: { title, status, detail, code, request_id: 'card-check' },
      })

    if (path === '/auth/me') return json(account)
    if (path === '/dashboards') {
      return json(reportList.listOf([reportFixtures.CARD_CODING_MODULE], { just_me: false }))
    }
    if (path === '/dashboards/card_coding') return json(reportFixtures.CARD_CODING)
    if (!path.startsWith('/finance/card')) {
      return problem(404, null, 'Not found', 'Not in this check.')
    }
    if (method !== 'GET') {
      const multipart = (request.headers()['content-type'] ?? '').startsWith('multipart/')
      sent.push({
        method,
        path,
        body: multipart || request.postData() === null ? null : request.postDataJSON(),
        form: multipart ? readForm(request) : null,
      })
      if (!canCode) {
        return problem(403, 'viewer_read_only', 'View only', 'Viewers can look, not change.')
      }
    }

    if (path === '/finance/card/form') return json({ ...card.FORM, can_code: canCode })
    if (path === '/finance/card/months') {
      const lines = state.lines
      return json({
        items:
          state.statements.length > 0
            ? [{ ...statsOf(lines), lines: lines.length, statements: 1, opens_on: `${MONTH}-01` }]
            : [],
      })
    }
    if (path === '/finance/card/accounts') {
      return json({
        items: card.ACCOUNTS,
        total: card.ACCOUNTS.length,
        active_total: card.ACCOUNTS.length,
        limit: 500,
        offset: 0,
      })
    }
    if (path === '/finance/card/statements/preview') {
      const form = sent.at(-1).form
      // A bank this office hasn't loaded before: its columns are asked for.
      if (form.file?.name.startsWith('new-bank') && form.fields.columns === undefined) {
        return json(card.PREVIEW_NEEDS_COLUMNS)
      }
      const lines = fileLines()
      return json({
        ...card.PREVIEW_READY,
        remembered: true,
        rows: lines.length,
        ready: lines.length,
        total: dollars(lines.reduce((sum, line) => sum + cents(line.amount), 0)),
        problems: [],
        problems_total: 0,
      })
    }
    if (path === '/finance/card/statements/load') {
      const fresh = fileLines().filter((line) => !state.lines.some((one) => one.id === line.id))
      if (fresh.length === 0) {
        return problem(409, 'nothing_new', 'Nothing new to load', 'Every line is loaded already.')
      }
      const seed = { id: card.STATEMENT_ID, month: MONTH, suggest: null }
      state.statements = [seed]
      state.lines.push(...fresh)
      return json(
        {
          statement: statementOut(seed),
          loaded: fresh.length,
          already_loaded: 0,
          problems: [],
          problems_total: 0,
          suggested_by_rule: fresh.filter((line) => line.suggestion?.by === 'rule').length,
          ai_started: false,
        },
        201,
      )
    }
    if (path === '/finance/card/statements') {
      for (const seed of state.statements) {
        if (seed.suggest?.status !== 'running') continue
        state.polls += 1
        if (state.polls < 2) continue
        // The suggestions are in: each line they found gets its own.
        const found = suggestions()
        for (const line of state.lines) {
          if (line.status === 'to_code' && found[line.id]) {
            save({ ...line, suggestion: found[line.id] })
          }
        }
        seed.suggest = {
          status: 'ready',
          note: null,
          started_at: NOW.toISOString(),
          finished_at: NOW.toISOString(),
        }
      }
      const items = state.statements.map(statementOut)
      return json({ items, total: items.length, limit: 50, offset: 0 })
    }
    const suggest = /^\/finance\/card\/statements\/([^/]+)\/suggest$/.exec(path)
    if (suggest) {
      const seed = state.statements.find((one) => one.id === suggest[1])
      if (!seed) return problem(404, 'statement_not_found', 'Not found', 'No such statement.')
      state.polls = 0
      seed.suggest = {
        status: 'running',
        note: null,
        started_at: NOW.toISOString(),
        finished_at: null,
      }
      return json(statementOut(seed))
    }
    const statement = /^\/finance\/card\/statements\/([^/]+)$/.exec(path)
    if (statement && method === 'DELETE') {
      if (state.lines.some((line) => line.status === 'exported')) {
        return problem(409, 'statement_exported', 'It has exported lines', 'Undo the export first.')
      }
      state.statements = state.statements.filter((one) => one.id !== statement[1])
      state.lines = state.lines.filter((line) => line.statement_id !== statement[1])
      return route.fulfill({ status: 204 })
    }
    if (path === '/finance/card/lines' && method === 'GET') return json(linesOut(query))
    if (path === '/finance/card/lines/confirm') {
      return json(
        batch(sent.at(-1).body.lines, (line) => {
          if (line.status !== 'to_code') return 'already_coded'
          const account = line.suggestion?.kind === 'sure' ? line.suggestion.account : null
          if (!account) return 'not_sure'
          return {
            ...line,
            status: 'coded',
            account,
            coded_by: PAT,
            coded_at: NOW.toISOString(),
          }
        }),
      )
    }
    if (path === '/finance/card/lines/uncode') {
      return json(
        batch(sent.at(-1).body.lines, (line) =>
          line.status === 'coded'
            ? { ...line, status: 'to_code', account: null, coded_by: null, coded_at: null }
            : 'not_coded',
        ),
      )
    }
    const receipt = /^\/finance\/card\/lines\/([^/]+)\/receipt$/.exec(path)
    if (receipt) {
      const line = state.lines.find((one) => one.id === receipt[1])
      if (!line) return problem(404, 'card_line_not_found', 'Not found', 'No such line.')
      if (method === 'PUT') {
        const file = sent.at(-1).form.file
        state.receipts.set(line.id, file)
        return json(
          save({
            ...line,
            receipt: {
              content_type: file.type || 'image/jpeg',
              size_bytes: file.bytes.length,
              added_at: NOW.toISOString(),
              url: `/api/v1/finance/card/lines/${line.id}/receipt`,
            },
          }),
        )
      }
      if (method === 'DELETE') return json(save({ ...line, receipt: null }))
      const file = state.receipts.get(line.id)
      return route.fulfill({
        status: 200,
        contentType: file?.type || 'application/pdf',
        headers: { 'cache-control': 'no-store' },
        body: file?.bytes ?? Buffer.from('%PDF-1.4\n'),
      })
    }
    const lineAt = /^\/finance\/card\/lines\/([^/]+)$/.exec(path)
    if (lineAt) {
      const line = state.lines.find((one) => one.id === lineAt[1])
      if (!line) return problem(404, 'card_line_not_found', 'Not found', 'No such line.')
      if (method === 'GET') return json(out(line))
      const patch = sent.at(-1).body
      if (line.status === 'exported') {
        return problem(409, 'line_exported', 'This line was exported', 'Undo the export first.')
      }
      if (line.version !== patch.version) {
        return problem(409, 'line_changed', 'This line changed', 'Someone else changed it.')
      }
      let next = line
      if (patch.account_code !== undefined) {
        const picked = card.ACCOUNTS.find((one) => one.code === patch.account_code)
        next = picked
          ? { ...next, status: 'coded', account: picked, coded_by: PAT, coded_at: NOW.toISOString() }
          : { ...next, status: 'to_code', account: null, coded_by: null, coded_at: null }
      }
      if (patch.note !== undefined) next = { ...next, note: patch.note === '' ? null : patch.note }
      return json(save(next))
    }
    if (path === '/finance/card/exports' && method === 'GET') {
      return json({ items: state.exports, total: state.exports.length, limit: 50, offset: 0 })
    }
    if (path === '/finance/card/exports' && method === 'POST') {
      const coded = state.lines.filter((line) => line.status === 'coded')
      if (coded.length === 0) {
        return problem(409, 'nothing_to_export', 'Nothing to export', 'No line is coded.')
      }
      made += 1
      const id = `eeeeeeee-0000-4000-8000-0000000001${made.toString().padStart(2, '0')}`
      const file = exportOf(id, sent.at(-1).body.layout ?? 'xero', coded)
      state.exports.unshift(file)
      for (const line of coded) save({ ...line, status: 'exported', export_id: id })
      return json(file, 201)
    }
    const exportAt = /^\/finance\/card\/exports\/([^/]+)\/(file|undo)$/.exec(path)
    if (exportAt) {
      const file = state.exports.find((one) => one.id === exportAt[1])
      if (!file) return problem(404, 'export_not_found', 'Not found', 'No such export.')
      if (exportAt[2] === 'file') {
        return route.fulfill({
          status: 200,
          contentType: 'text/csv; charset=utf-8',
          headers: {
            'content-disposition': `attachment; filename="${file.file_name}"`,
            'cache-control': 'no-store',
          },
          body: '*ContactName,*InvoiceNumber,*InvoiceDate,Description,*UnitAmount,*AccountCode\n',
        })
      }
      const lines = state.lines.filter((line) => line.export_id === file.id)
      for (const line of lines) save({ ...line, status: 'coded', export_id: null })
      state.exports = state.exports.filter((one) => one.id !== file.id)
      return json({ lines: lines.length, month: file.month })
    }
    return problem(404, null, 'Not found', 'Not in this check.')
  }
  return { answer, sent, state }
}

// --- What the checks read off the page -----------------------------------------------------------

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
        if (element.closest('.sr-only, [inert], [aria-hidden=true], [hidden]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        const style = getComputedStyle(element)
        const clips = ['hidden', 'clip'].includes(style.overflowX)
        const truncates = style.textOverflow === 'ellipsis' || element.closest('[title]')
        // A row that scrolls sideways on purpose (the steps on a phone) isn't cut off.
        let scrolls = false
        for (let up = element.parentElement; up && up !== box; up = up.parentElement) {
          if (['auto', 'scroll'].includes(getComputedStyle(up).overflowX)) scrolls = true
        }
        if (scrolls) {
          // Still counted for its tap size, below.
        } else if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && !truncates && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          // A count's link in the month's box is one digit wide: it is a control to tap too.
          'button, input:not([type=file]), select, textarea, [role=radio], [role=checkbox], [role=combobox], a[data-slot=button], [data-slot=month-counts] a',
        )
        if (taps && control) {
          // A tick box is small to look at, with a wider place to tap around it (its label).
          const place = element.matches('[role=checkbox]')
            ? (element.closest('label') ?? element)
            : element
          const room = place.getBoundingClientRect()
          const reach = Math.max(
            room.height,
            parseFloat(getComputedStyle(place, '::after').height) || 0,
          )
          if (
            reach < tap - 0.5 ||
            (room.width < tap - 0.5 && place === element && !element.matches('[role=checkbox]'))
          ) {
            small.push(`${named(element)} is ${Math.round(room.width)}x${Math.round(reach)}`)
          }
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
  check(fit.found, `${at}: it is there`)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every control is at least ${TAP.toString()}px to tap ${fit.small.slice(0, 5).join('; ')}`,
    )
  }
}

/** True when the page's own background is dark. */
function isDark(page) {
  return page.evaluate(() => {
    const colour = getComputedStyle(document.body).backgroundColor
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d')
    context.fillStyle = colour
    context.fillRect(0, 0, 1, 1)
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
    return (red * 299 + green * 587 + blue * 114) / 1000 < 90
  })
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** A page of the site at a size, in light or dark, answered by `service`. */
async function openAs(browser, size, mobile, dark, service) {
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    colorScheme: dark ? 'dark' : 'light',
    isMobile: mobile,
    hasTouch: mobile,
    acceptDownloads: true,
  })
  if (dark) {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  await page.clock.setFixedTime(NOW)
  await page.route('**/api/v1/**', service.answer)
  return page
}

/** A small real JPEG, as a receipt photo. */
async function photo(browser) {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } })
  await page.setContent('<body style="margin:0;background:#ddd;font:24px monospace">Receipt</body>')
  const bytes = await page.screenshot({ type: 'jpeg', quality: 80 })
  await page.close()
  return bytes
}

function csv(name) {
  return {
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Posted,Details,Debit,Cardholder\n03/11/2026,SAMPLE TAXI MELBOURNE,27.40,Jo Sample\n',
    ),
  }
}

/** Tab until the focus is on what `matches` (run in the page) says, or give up. */
async function tabTo(page, matches, words, most = 150) {
  for (let presses = 0; presses < most; presses += 1) {
    await page.keyboard.press('Tab')
    const there = await page.evaluate(
      ({ source }) => {
        const test = new Function('element', `return (${source})(element)`)
        const element = document.activeElement
        return element !== null && Boolean(test(element))
      },
      { source: matches.toString() },
    )
    if (there) return true
  }
  check(false, `by keyboard: Tab reaches ${words}`)
  return false
}

/** What has the focus, as "tag slot": "section card-exports". "body" means it was lost. */
const focusedOn = (page) =>
  page.evaluate(() => {
    const element = document.activeElement
    if (element === null || element === document.body) return 'body'
    return `${element.tagName.toLowerCase()} ${element.getAttribute('data-slot') ?? ''}`.trim()
  })

/** Puts the focus on the Undo of the notice that says `words`, and presses Enter. */
async function pressNoticeUndo(page, words) {
  const undo = page
    .locator('[data-sonner-toast]', { hasText: words })
    .first()
    .locator('button', { hasText: 'Undo' })
  await undo.waitFor({ timeout: 5000 })
  await undo.focus()
  await page.keyboard.press('Enter')
}

/** Waits until no notice is left on screen, so the next one is the only one. */
async function noNotices(page) {
  await page
    .waitForFunction(() => document.querySelectorAll('[data-sonner-toast]').length === 0, null, {
      timeout: 20_000,
    })
    .catch(() => undefined)
}

const steps = async (page) =>
  (await page.locator('[data-slot=card-line] [data-slot=line-status]').allTextContents()).map(
    (word) => word.trim(),
  )
const count = (words, word) => words.filter((one) => one === word).length
const posts = (service, path, method = 'POST') =>
  service.sent.filter((call) => call.method === method && call.path === path)

// --- The checks ----------------------------------------------------------------------------------

async function laptopChecks(browser) {
  const at = 'at 1440px, by keyboard'
  const service = finance(me('staff', CODER), [], true)
  const page = await openAs(browser, LAPTOP, false, false, service)
  await page.goto(`${base}finance/card`)
  await page.getByText('No card statement yet.').waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)
  check(!(await isDark(page)), `${at}: the page is light`)
  report(`${at}, with no statement`, await measure(page, '#page', false), false)
  await shot(page, 'card-1440-empty')

  // --- Load the statement ---
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  const loadButton = (element) => element.matches('[data-load=statement]')
  if (!(await tabTo(page, loadButton, '"Load the card statement"'))) {
    await page.close()
    return
  }
  await page.keyboard.press('Enter')
  const sheet = page.locator('[data-slot=load-statement]').first()
  await sheet.waitFor()
  await page.waitForTimeout(600)
  check(page.url().includes('load=statement'), `${at}: the open sheet is in the address`)
  const sheetBox = await sheet.boundingBox()
  check(
    sheetBox !== null &&
      Math.abs(sheetBox.width - PANEL_WIDTH) <= 1 &&
      Math.abs(sheetBox.x + sheetBox.width - LAPTOP.width) <= 1,
    `${at}: "Load the card statement" opens a ${PANEL_WIDTH.toString()}px panel at the right (${sheetBox ? Math.round(sheetBox.width).toString() : 'none'}px)`,
  )
  check(
    await page.evaluate(
      () =>
        document.querySelector('[data-slot=load-statement]')?.contains(document.activeElement) ??
        false,
    ),
    `${at}: the focus is inside the panel`,
  )
  // The file itself is given to the field: a file picker is the computer's own window.
  await sheet.locator('input[type=file]').setInputFiles(csv('november.csv'))
  const summary = sheet.locator('[data-slot=statement-summary]')
  await summary.waitFor({ timeout: 10_000 })
  const summaryWords = ((await summary.textContent()) ?? '').trim()
  check(
    summaryWords.includes('7 lines would load for November 2026.'),
    `${at}: the file says what it would load before anything is saved (${summaryWords})`,
  )
  check(
    ((await sheet.locator('[data-slot=columns-source]').textContent()) ?? '').includes(
      'picked last time',
    ),
    `${at}: the remembered columns are offered`,
  )
  check(
    posts(service, '/finance/card/statements/load').length === 0,
    `${at}: nothing is loaded by the look`,
  )
  await page.waitForTimeout(300)
  report(`${at}, the statement panel`, await measure(page, '[data-slot=load-statement]', false))
  await shot(page, 'card-1440-load')
  if (await tabTo(page, (element) => element.textContent === 'Load 7 lines', '"Load 7 lines"', 60)) {
    // A double press, as fast as a key repeats.
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.locator('[data-slot=card-line]').first().waitFor({ timeout: 10_000 })
    await page.waitForTimeout(600)
    const loads = posts(service, '/finance/card/statements/load')
    check(loads.length === 1, `${at}: two fast Enters load the statement once (${loads.length})`)
    check(
      loads[0]?.form.fields.spends_are === 'positive' &&
        JSON.parse(loads[0]?.form.fields.columns ?? '{}').date === 'Posted' &&
        loads[0]?.form.file?.name === 'november.csv',
      `${at}: the load carries the file, the columns and how a spend is written`,
    )
    check(
      page.url().includes(`month=${MONTH}`) && !page.url().includes('load='),
      `${at}: the sheet closes and the address gets the month (${new URL(page.url()).search})`,
    )
    check(
      await page.evaluate(
        () => document.activeElement !== null && document.activeElement !== document.body,
      ),
      `${at}: the focus isn't lost when the sheet closes`,
    )
  }
  check((await page.locator('[data-slot=card-line]').count()) === 7, `${at}: the 7 lines show`)
  const due = ((await page.locator('[data-slot=month-due]').textContent()) ?? '').trim()
  check(
    due.includes('Due Mon 7 Dec') && due.includes('5th working day') && !due.includes('Overdue'),
    `${at}: the month says its due day, and isn't overdue on it (${due})`,
  )
  const totals = ((await page.locator('[data-slot=lines-totals]').textContent()) ?? '').trim()
  check(
    totals.includes('7 lines match') && totals.includes('A$2,370.45'),
    `${at}: the totals are the server's, to the cent (${totals})`,
  )
  report(`${at}, the lines`, await measure(page, '#page', false), false)
  await shot(page, 'card-1440-lines')

  // --- Suggest codes ---
  const suggest = (element) => (element.getAttribute('aria-label') ?? '').startsWith('Suggest codes')
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  if (await tabTo(page, suggest, '"Suggest codes"')) {
    await page.keyboard.press('Enter')
    const working = page.locator('[data-slot=card-statement] [data-slot=ai-working]')
    await working.waitFor({ timeout: 5000 }).catch(() => undefined)
    check(await working.isVisible(), `${at}: "Suggest codes" shows the AI at work`)
    const onRow = await focusedOn(page)
    check(
      onRow === 'li card-statement',
      `${at}: "Suggest codes" is gone while AI works, so the statement's row has the focus (${onRow})`,
    )
    await shot(page, 'card-1440-suggesting')
    await page.getByText('The suggestions are in.').waitFor({ timeout: 20_000 })
    check(
      posts(service, `/finance/card/statements/${card.STATEMENT_ID}/suggest`).length === 1,
      `${at}: it is asked for once`,
    )
    await page.locator('[data-slot=line-suggestion][data-kind=question]').waitFor({ timeout: 5000 })
    const kinds = await page
      .locator('[data-slot=line-suggestion]')
      .evaluateAll((all) => all.map((one) => one.getAttribute('data-kind')))
    check(
      count(kinds, 'sure') === 4 && count(kinds, 'question') === 1 && count(kinds, 'none') === 2,
      `${at}: the lines fill in: 4 sure, 1 question, 2 with none (${kinds.join(', ')})`,
    )
    check(
      !(await working.isVisible().catch(() => false)),
      `${at}: the AI's work goes when it ends`,
    )
  }

  // --- Confirm the sure ones ---
  await page.waitForTimeout(400)
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  if (
    await tabTo(page, (element) => element.textContent === 'Confirm 4 codes', '"Confirm 4 codes"')
  ) {
    const ring = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement)
      return style.boxShadow !== 'none' || style.outlineStyle !== 'none'
    })
    check(ring, `${at}: the focused button shows a focus ring`)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.getByText('4 codes confirmed.').waitFor({ timeout: 10_000 })
    const confirms = posts(service, '/finance/card/lines/confirm')
    check(
      confirms.length === 1 && confirms[0].body.lines.length === 4,
      `${at}: two fast Enters confirm the 4 sure codes in one request (${confirms.length})`,
    )
    await page.waitForTimeout(500)
    check(
      await page.evaluate(
        () =>
          document.activeElement !== null &&
          document.activeElement !== document.body &&
          (document.querySelector('#page')?.contains(document.activeElement) ?? false),
      ),
      `${at}: after the batch the focus is still in the page`,
    )
    check(count(await steps(page), 'Coded') === 4, `${at}: 4 lines say Coded`)
  }

  // --- Answer the question ---
  const clientMeals = (element) =>
    (element.getAttribute('aria-label') ?? '') ===
    'Code SAMPLE CAFE CARLTON to 6-1300 Client meals'
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  if (await tabTo(page, clientMeals, "the question's first answer")) {
    await page.keyboard.press('Enter')
    await page.getByText('Coded to 6-1300 Client meals.').waitFor({ timeout: 10_000 })
    const change = posts(service, `/finance/card/lines/${card.CAFE_ID}`, 'PATCH')
    check(
      change.length === 1 && change[0].body.account_code === '6-1300',
      `${at}: Enter on an answer codes the line to it`,
    )
    // The notice's Undo goes with its notice: the line's row takes the focus.
    await pressNoticeUndo(page, 'Coded to 6-1300 Client meals.')
    await page
      .locator(`[data-line-row="${card.CAFE_ID}"] [data-slot=line-suggestion]`)
      .waitFor({ timeout: 10_000 })
    await page.waitForTimeout(400)
    check(
      await page.evaluate(
        (id) => document.activeElement?.matches(`[data-line-row="${id}"] a`) ?? false,
        card.CAFE_ID,
      ),
      `${at}: after the notice's Undo the line's row has the focus (${await focusedOn(page)})`,
    )
    // Coded again, for the steps below.
    if (await tabTo(page, clientMeals, "the question's first answer, again", 20)) {
      await page.keyboard.press('Enter')
      await page
        .locator(`[data-line-row="${card.CAFE_ID}"][data-status=coded]`)
        .waitFor({ timeout: 10_000 })
    }
  }

  // --- One line's panel ---
  await page.waitForTimeout(500)
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  const hardwareRow = (element) =>
    element.matches('[data-slot=card-line] a') &&
    element.textContent === 'SAMPLE HARDWARE PTY LTD'
  if (await tabTo(page, hardwareRow, "a line's row")) {
    await page.keyboard.press('Enter')
    const panel = page.locator('[data-slot=line-panel]')
    await panel.waitFor()
    await page.waitForTimeout(600)
    const box = await panel.boundingBox()
    check(
      box !== null &&
        Math.abs(box.width - PANEL_WIDTH) <= 1 &&
        Math.abs(box.x + box.width - LAPTOP.width) <= 1,
      `${at}: a line opens in a ${PANEL_WIDTH.toString()}px panel at the right (${box ? Math.round(box.width).toString() : 'none'}px)`,
    )
    const listBox = await page.locator('[data-slot=card-lines]').boundingBox()
    check(listBox !== null && listBox.x < (box?.x ?? 0), `${at}: the list stays beside the panel`)
    const words = (await panel.textContent()) ?? ''
    check(
      words.includes('A$1,284.95') && words.includes('No suggestion yet.'),
      `${at}: the panel has the line's amount and says it has no suggestion`,
    )
    report(`${at}, one line's panel`, await measure(page, '[data-slot=line-panel]', false), false)
    await shot(page, 'card-1440-line')
    // A note, by keyboard: Save and Cancel go once it is saved, and the note keeps the focus.
    const noteBox = (element) => element.matches('[data-slot=line-note] textarea')
    if (await tabTo(page, noteBox, "the line's note", 30)) {
      await page.keyboard.type('Drill bits for the Northwind fit-out')
      await page.keyboard.press('Tab')
      check(
        await page.evaluate(() => document.activeElement?.textContent === 'Save the note'),
        `${at}: the next Tab after the note is "Save the note"`,
      )
      await page.keyboard.press('Enter')
      await page.getByText('Note saved.').waitFor({ timeout: 10_000 })
      await page.waitForTimeout(400)
      const onNote = await focusedOn(page)
      check(
        onNote === 'textarea textarea',
        `${at}: after "Save the note" the note has the focus (${onNote})`,
      )
      check(
        (await panel.getByRole('button', { name: 'Save the note' }).count()) === 0,
        `${at}: and nothing is left to save`,
      )
      // Words typed and not saved come back when the panel opens again.
      await page.keyboard.type(' and a spare')
      await page.keyboard.press('Escape')
      await panel.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
      await page.waitForTimeout(300)
      await page.keyboard.press('Enter')
      await panel.waitFor()
      await page.waitForTimeout(600)
      check(
        (await panel.locator('[data-slot=line-note] textarea').inputValue()) ===
          'Drill bits for the Northwind fit-out and a spare' &&
          ((await panel.textContent()) ?? '').includes("This note isn't saved yet."),
        `${at}: words typed and not saved are there again after Esc, and it says so`,
      )
      await panel.getByRole('button', { name: 'Cancel' }).click()
    }
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
    await page.waitForTimeout(300)
    check(
      await page.evaluate(
        (id) => document.activeElement?.matches(`[data-line-row="${id}"] a`) ?? false,
        card.HARDWARE_ID,
      ),
      `${at}: Esc closes the panel and gives the focus back to its row`,
    )
    check(!page.url().includes('line='), `${at}: the line is out of the address`)
  }

  // --- Export, then undo ---
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  if (await tabTo(page, (element) => element.textContent === 'Export for Xero', '"Export for Xero"')) {
    const download = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    const file = await download
    check(
      file !== null && file.suggestedFilename() === `card-coding-${MONTH}-xero.csv`,
      `${at}: the export downloads as a file (${file ? file.suggestedFilename() : 'no download'})`,
    )
    await page.getByText('5 lines exported for Xero.', { exact: false }).waitFor({ timeout: 10_000 })
    await page.waitForTimeout(600)
    const afterExport = await focusedOn(page)
    check(
      afterExport === 'section card-exports',
      `${at}: nothing is left to export, so the Exports box takes the focus (${afterExport})`,
    )
    const exports = posts(service, '/finance/card/exports')
    check(
      exports.length === 1 && exports[0].body.month === MONTH && exports[0].body.layout === 'xero',
      `${at}: two fast Enters make one export of the month (${exports.length})`,
    )
    const after = await steps(page)
    check(
      count(after, 'Exported') === 5 && count(after, 'To code') === 2,
      `${at}: the 5 coded lines lock as Exported, and 2 stay To code (${after.join(', ')})`,
    )
    check(
      (await page
        .locator(`[data-line-row="${card.TAXI_ID}"]`)
        .getByRole('checkbox')
        .count()) === 0,
      `${at}: an exported line has no tick box`,
    )
    await shot(page, 'card-1440-exported')

    const undo = (element) =>
      element.textContent === 'Undo export' && element.closest('[data-slot=exports-made]') !== null
    await page.locator('body').click({ position: { x: 2, y: 2 } })
    if (await tabTo(page, undo, '"Undo export"')) {
      await page.keyboard.press('Enter')
      const dialog = page.getByRole('alertdialog')
      await dialog.waitFor()
      await page.waitForTimeout(300)
      check(
        ((await dialog.textContent()) ?? '').includes('Its 5 lines go back to Coded'),
        `${at}: "Undo export" asks first, and says what it does`,
      )
      check(
        posts(service, `/finance/card/exports/${service.state.exports[0]?.id}/undo`).length === 0,
        `${at}: nothing is undone before the answer`,
      )
      const id = service.state.exports[0]?.id
      // A no gives the focus back to "Undo export": first Esc, then "Keep it".
      const onUndoExport = () =>
        page.evaluate(
          () =>
            document.activeElement?.textContent === 'Undo export' &&
            document.activeElement.closest('[data-slot=exports-made]') !== null,
        )
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
      await page.waitForTimeout(300)
      check(
        await onUndoExport(),
        `${at}: Esc in "Undo this export?" gives the focus back to "Undo export" (${await focusedOn(page)})`,
      )
      await page.keyboard.press('Enter')
      await dialog.waitFor()
      await page.waitForTimeout(300)
      if (await tabTo(page, (element) => element.textContent === 'Keep it', '"Keep it"', 10)) {
        await page.keyboard.press('Enter')
        await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
        await page.waitForTimeout(300)
        check(
          (await onUndoExport()) && posts(service, `/finance/card/exports/${id}/undo`).length === 0,
          `${at}: "Keep it" does the same, and nothing is undone (${await focusedOn(page)})`,
        )
      }
      await page.keyboard.press('Enter')
      await dialog.waitFor()
      await page.waitForTimeout(300)
      if (
        await tabTo(page, (element) => element.textContent === 'Undo the export', 'its yes', 10)
      ) {
        await page.keyboard.press('Enter')
        await page.getByText('Export undone. 5 lines are Coded again.').waitFor({ timeout: 10_000 })
        await page.waitForTimeout(600)
        check(
          posts(service, `/finance/card/exports/${id}/undo`).length === 1 &&
            count(await steps(page), 'Coded') === 5,
          `${at}: the yes undoes it once, and the 5 lines are Coded again`,
        )
        const focused = await page.evaluate(() => {
          const element = document.activeElement
          return `${element?.tagName.toLowerCase() ?? 'none'} ${element?.getAttribute('data-slot') ?? ''}`.trim()
        })
        check(
          focused === 'section card-exports',
          `${at}: its row is gone, so the Exports box takes the focus (${focused})`,
        )
        await page.keyboard.press('Tab')
        check(
          await page.evaluate(() => document.activeElement?.textContent === 'Export for Xero'),
          `${at}: and the next Tab is "Export for Xero"`,
        )
        // Export again, then the notice's Undo: it goes with its notice, and the box takes over.
        await noNotices(page)
        const again = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null)
        await page.keyboard.press('Enter')
        await again
        await pressNoticeUndo(page, '5 lines exported for Xero.')
        await page
          .getByText('Export undone. 5 lines are Coded again.')
          .first()
          .waitFor({ timeout: 10_000 })
        await page.waitForTimeout(800)
        const afterUndo = await focusedOn(page)
        check(
          afterUndo === 'section card-exports' && count(await steps(page), 'Coded') === 5,
          `${at}: after the export notice's Undo the Exports box has the focus (${afterUndo})`,
        )
        // And it stays there once the last notice has gone: the notices' own code doesn't take
        // the focus back to where it was before the notice.
        await noNotices(page)
        const later = await focusedOn(page)
        check(
          later === 'section card-exports',
          `${at}: and it is still there once the notices have gone (${later})`,
        )
      }
    }
  }
  report(`${at}, at the end`, await measure(page, '#page', false), false)

  // --- Delete the statement: the month stays in the address, with nothing in it ---
  await deleteByKeyboard(page, service, at)
  await page.getByText('No statement for November 2026 yet.').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(500)
  check(
    await page.evaluate(() => document.activeElement?.matches('[data-slot=month-pick]') ?? false),
    `${at}: its row is gone, so the month's pick takes the focus`,
  )
  report(`${at}, a month with no statement`, await measure(page, '#page', false), false)
  await shot(page, 'card-1440-deleted')
  await page.close()
}

/** Tab to the statement's Delete, Enter, then Enter on the yes. */
async function deleteByKeyboard(page, service, at) {
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  const deleteIt = (element) => (element.getAttribute('aria-label') ?? '').startsWith('Delete ')
  if (!(await tabTo(page, deleteIt, "the statement's Delete"))) return
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('alertdialog')
  await dialog.waitFor()
  await page.waitForTimeout(300)
  check(
    ((await dialog.textContent()) ?? '').includes("This can't be undone.") &&
      posts(service, `/finance/card/statements/${card.STATEMENT_ID}`, 'DELETE').length === 0,
    `${at}: Delete asks first, and says what goes`,
  )
  // A no gives the focus back to "Delete".
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  await page.waitForTimeout(300)
  check(
    await page.evaluate(() =>
      (document.activeElement?.getAttribute('aria-label') ?? '').startsWith('Delete '),
    ),
    `${at}: Esc in "Delete this statement?" gives the focus back to "Delete" (${await focusedOn(page)})`,
  )
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  await page.waitForTimeout(300)
  if (await tabTo(page, (element) => element.textContent === 'Delete the statement', 'its yes', 10)) {
    await page.keyboard.press('Enter')
    await page.getByText('Statement deleted.').waitFor({ timeout: 10_000 })
    check(
      posts(service, `/finance/card/statements/${card.STATEMENT_ID}`, 'DELETE').length === 1,
      `${at}: the yes deletes it once`,
    )
  }
}

/** The only statement goes, with no month in the address: the page is back at its first step. */
async function deleteChecks(browser) {
  const at = 'at 1440px, deleting the only statement'
  const service = finance(me('staff', CODER), fileLines(), true)
  const page = await openAs(browser, LAPTOP, false, false, service)
  await page.goto(`${base}finance/card`)
  await page.locator('[data-slot=card-line]').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)
  await deleteByKeyboard(page, service, at)
  await page.getByText('No card statement yet.').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(500)
  check(
    await page.evaluate(() => document.activeElement?.matches('[data-load]') ?? false),
    `${at}: the month is gone, so a "Load" button takes the focus`,
  )
  await page.close()
}

async function phoneChecks(browser, dark) {
  const mode = dark ? 'dark' : 'light'
  const at = `on a phone, ${mode}`
  const service = finance(me('staff', CODER), mixedLines(), true)
  const page = await openAs(browser, PHONE, true, dark, service)
  await page.goto(`${base}finance/card?month=${MONTH}`)
  await page.locator('[data-slot=card-line]').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(500)
  check((await isDark(page)) === dark, `${at}: the page is ${mode}`)
  report(`${at}, Card coding`, await measure(page, '#page', true), true)
  await shot(page, `card-phone-${mode}`)
  await page.locator('[data-slot=card-lines]').scrollIntoViewIfNeeded()
  await shot(page, `card-phone-lines-${mode}`)
  // A line's description keeps the row's width: only the amount sits beside it, and the badges
  // are on their own line under it.
  const rows = await page.locator('[data-slot=card-line]').evaluateAll((all) =>
    all.map((row) => {
      const words = row.querySelector('a').parentElement.getBoundingClientRect()
      const amount = row.querySelector('[data-slot=line-amount]').getBoundingClientRect()
      const badges = row.querySelector('[data-slot=line-badges]').getBoundingClientRect()
      return {
        share: words.width / row.getBoundingClientRect().width,
        beside: Math.abs(amount.top - words.top) < 4,
        under: badges.top >= words.bottom - 1,
      }
    }),
  )
  const narrowest = Math.min(...rows.map((row) => row.share))
  check(
    rows.length > 0 && narrowest >= 0.5 && rows.every((row) => row.beside && row.under),
    `${at}: a line's description has most of its row (${Math.round(narrowest * 100).toString()}% at least), the amount beside it and the badges under it`,
  )
  const counts = await page
    .locator('[data-slot=month-counts] a')
    .evaluateAll((all) => all.map((link) => link.getBoundingClientRect()).map((box) => [box.width, box.height]))
  check(
    counts.length > 0 && counts.every(([wide, high]) => wide >= TAP - 0.5 && high >= TAP - 0.5),
    `${at}: each count's link is at least 44px each way (${counts.map(([wide, high]) => `${Math.round(wide).toString()}x${Math.round(high).toString()}`).join(', ')})`,
  )

  // --- A line, as a sheet ---
  await page.locator(`[data-line-row="${card.HARDWARE_ID}"] a`).tap()
  const sheet = page.locator('[data-slot=bottom-sheet]')
  await sheet.waitFor()
  await sheet.locator('[data-slot=line-receipt]').waitFor()
  await page.waitForTimeout(500)
  const box = await sheet.boundingBox()
  check(
    box !== null && Math.abs(box.y + box.height - PHONE.height) < 2,
    `${at}: a line opens as a sheet from the bottom`,
  )
  report(`${at}, one line's sheet`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, `card-phone-line-${mode}`)
  if (dark) {
    await page.close()
    return
  }

  await sheet
    .locator('[data-slot=receipt-file]')
    .setInputFiles({ name: 'IMG_0412.jpg', mimeType: 'image/jpeg', buffer: await photo(browser) })
  await page.getByText('Receipt saved.').waitFor({ timeout: 15_000 })
  const puts = posts(service, `/finance/card/lines/${card.HARDWARE_ID}/receipt`, 'PUT')
  check(
    puts.length === 1 && puts[0].form.file?.type === 'image/jpeg',
    `${at}: a receipt photo is sent once, as a JPEG`,
  )
  await sheet.locator('[data-slot=line-receipt] img').waitFor({ timeout: 5000 })
  check(
    await sheet
      .locator('[data-slot=line-receipt] img')
      .evaluate((img) => img.complete && img.naturalWidth > 0)
      .catch(() => false),
    `${at}: the receipt is drawn from its own route`,
  )
  await page.waitForTimeout(300)
  report(`${at}, a line with its receipt`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  await page.waitForTimeout(400)
  check(
    (await page
      .locator(`[data-line-row="${card.HARDWARE_ID}"] [data-slot=line-missing-receipt]`)
      .count()) === 0,
    `${at}: the list no longer says "Missing receipt" for it`,
  )

  // --- A filter, by touch ---
  await page
    .locator('[data-slot=card-filters]')
    .getByText('To code', { exact: true })
    .first()
    .tap()
  await page.waitForFunction(() => window.location.search.includes('status=to_code'))
  await page.waitForTimeout(500)
  const filtered = await steps(page)
  check(
    filtered.length === 5 && filtered.every((word) => word === 'To code'),
    `${at}: a tap on "To code" filters the list, and the filter is in the address (${filtered.length} lines)`,
  )
  report(`${at}, filtered`, await measure(page, '#page', true), true)

  // --- Load a statement from a bank that is new here ---
  const load = page.locator('[data-load=statement]').first()
  await load.scrollIntoViewIfNeeded()
  await load.tap()
  const loadSheet = page.locator('[data-slot=bottom-sheet]')
  await loadSheet.waitFor()
  await page.waitForTimeout(500)
  const loadBox = await loadSheet.boundingBox()
  check(
    loadBox !== null && Math.abs(loadBox.y + loadBox.height - PHONE.height) < 2,
    `${at}: "Load the card statement" opens as a sheet from the bottom`,
  )
  await loadSheet.locator('input[type=file]').setInputFiles(csv('new-bank.csv'))
  await loadSheet.getByText('Which column is the date?').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  check(
    ((await loadSheet.textContent()) ?? '').includes(
      'Pick the date, the description and the amount to go on.',
    ),
    `${at}: a new bank's file asks which column is which`,
  )
  report(`${at}, the columns`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, 'card-phone-columns')
  check(
    posts(service, '/finance/card/statements/load').length === 0,
    `${at}: and nothing is loaded`,
  )
  await page.close()
}

async function viewerChecks(browser) {
  const at = 'on a phone, a Viewer'
  const service = finance(me('viewer', CODER), mixedLines(), false)
  const page = await openAs(browser, PHONE, true, false, service)
  await page.goto(`${base}finance/card?month=${MONTH}`)
  await page.locator('[data-slot=card-line]').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(500)
  check(
    ((await page.locator('[data-slot=view-only]').textContent()) ?? '').includes('View only.'),
    `${at}: the page says it is view only`,
  )
  check((await page.locator('[data-slot=card-line]').count()) === 7, `${at}: the 7 lines show`)
  const changers = await page
    .locator('#page')
    .getByRole('button', {
      name: /^(Load the|Suggest codes|Accept|Confirm|Export for|Undo export|Delete|Pick a code|Code )/,
    })
    .count()
  check(
    changers === 0 && (await page.locator('#page').getByRole('checkbox').count()) === 0,
    `${at}: no button or tick box changes anything (${changers})`,
  )
  report(`${at}, Card coding`, await measure(page, '#page', true), true)
  await shot(page, 'card-phone-viewer')
  check(
    service.sent.length === 0,
    `${at}: the page asks for no change (${service.sent.length})`,
  )
  await page.close()
}

async function reportChecks(browser, size, mobile, dark) {
  const mode = dark ? 'dark' : 'light'
  const at = `Reporting's Card coding report, ${size.width.toString()}px, ${mode}`
  const service = finance(me('staff', CODER), mixedLines(), true)
  const page = await openAs(browser, size, mobile, dark, service)
  await page.goto(`${base}reporting/card_coding`)
  await page
    .getByText("Is this month's card statement coded and ready to close?")
    .first()
    .waitFor({ timeout: 30_000 })
  await page.getByText('Months to close').first().waitFor({ timeout: 10_000 })
  await page.waitForTimeout(600)
  check((await isDark(page)) === dark, `${at}: the page is ${mode}`)
  report(at, await measure(page, '#page', mobile), mobile)
  const linksNow = () =>
    page
      .locator('#page a[href^="/finance/card"]')
      .evaluateAll((all) => all.map((one) => one.getAttribute('href')))
  const links = await linksNow()
  // From a tablet up the two charts share one box, a tab each.
  const tab = page.getByRole('tab', { name: 'Spend by account' })
  if ((await tab.count()) > 0) {
    await tab.click()
    await page.waitForTimeout(400)
    links.push(...(await linksNow()))
    report(`${at}, spend by account`, await measure(page, '#page', mobile), mobile)
    await shot(page, `card-report-spend-${size.width.toString()}-${mode}`)
  }
  const wanted = Object.values(reportFixtures.CARD_LINKS)
  check(
    wanted.every((href) => links.includes(href)),
    `${at}: every card, bar and row opens Card coding with its filter (${links.length.toString()} links)`,
  )
  await shot(page, `card-report-${size.width.toString()}-${mode}`)
  if (!dark && !mobile) {
    await page.locator(`#page a[href="${reportFixtures.CARD_LINKS.lines_to_code}"]`).first().click()
    await page.locator('[data-slot=card-line]').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(400)
    const shown = await steps(page)
    check(
      page.url().endsWith(reportFixtures.CARD_LINKS.lines_to_code) &&
        shown.length > 0 &&
        shown.every((word) => word === 'To code'),
      `${at}: "Lines left to code" opens the page on the lines it counted (${shown.length.toString()})`,
    )
  }
  await page.close()
}

/** Where the filters start, from the top of the page, whatever the scroll. */
function filtersTop(page) {
  return page.evaluate(() => {
    const filters = document.querySelector('[data-slot=card-filters]')
    return filters ? Math.round(filters.getBoundingClientRect().top + window.scrollY) : null
  })
}

async function darkLaptop(browser) {
  const at = 'at 1440px, dark'
  const service = finance(me('staff', CODER), mixedLines(), true)
  const page = await openAs(browser, LAPTOP, false, true, service)
  await page.goto(`${base}finance/card?month=${MONTH}`)
  // The filters show with the month, before its statements, its exports and its lines are in.
  await page.locator('[data-slot=card-filters]').waitFor({ timeout: 30_000 })
  const first = await filtersTop(page)
  await page.locator('[data-slot=card-line]').first().waitFor({ timeout: 30_000 })
  await page.locator('[data-slot=card-export]').first().waitFor({ timeout: 10_000 })
  await page.waitForTimeout(800)
  const settled = await filtersTop(page)
  check(
    first !== null && settled !== null && Math.abs(settled - first) <= 2,
    `${at}: the filters don't move while the statements and the exports load (${String(first)}px, then ${String(settled)}px)`,
  )
  check(await isDark(page), `${at}: the page is dark`)
  report(`${at}, Card coding`, await measure(page, '#page', false), false)
  await shot(page, 'card-1440-dark')
  await page.locator(`[data-line-row="${card.SOFTWARE_ID}"] a`).click()
  await page.locator('[data-slot=line-panel]').waitFor()
  await page.waitForTimeout(500)
  report(`${at}, one line's panel`, await measure(page, '[data-slot=line-panel]', false), false)
  await shot(page, 'card-1440-line-dark')
  await page.close()
}

const browser = await chromium.launch()
try {
  await laptopChecks(browser)
  await deleteChecks(browser)
  await phoneChecks(browser, false)
  await viewerChecks(browser)
  await reportChecks(browser, LAPTOP, false, false)
  await reportChecks(browser, PHONE, true, false)
  await darkLaptop(browser)
  await phoneChecks(browser, true)
  await reportChecks(browser, LAPTOP, false, true)
  await reportChecks(browser, PHONE, true, true)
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
