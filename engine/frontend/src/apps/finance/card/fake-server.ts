/**
 * A fake backend for Card coding's tests (PLAN-V35 T3-4). It answers as the routes do
 * (`backend/apps/finance/api_card.py`), keeps the lines, the statements and the exports between
 * requests, and records every request, so a test can check what was asked and how often.
 *
 * It follows the server's own rules where a screen depends on them: a change needs the line's
 * `version` (409 `line_changed`), an exported line is locked (409 `line_exported`), a batch
 * answers with what it did and what it skipped and why, an export takes every Coded line of the
 * month, and a statement with an exported line can't be deleted. Made-up names only
 * (`fixtures.ts`).
 *
 *     const server = cardServer({ lines: [line(), cafe()] })
 *     ... sent(server, 'POST', '/finance/card/lines/confirm') lists the confirms.
 */
import { vi } from 'vitest'
import type {
  CardAccount,
  CardAccountsPreview,
  CardExport,
  CardForm,
  CardLine,
  CardLineRef,
  CardLoad,
  CardMonth,
  CardSkipped,
  CardStatement,
  CardStatementPreview,
} from '@/api/hooks/finance-card'
import { PAT } from '../fixtures'
import {
  ACCOUNTS,
  ACCOUNTS_PREVIEW,
  FORM,
  lineReceiptUrl,
  PREVIEW_READY,
  STATEMENT_ID,
} from './fixtures'

const API = '/api/v1'
const CARD = '/finance/card'

export interface Sent {
  method: string
  path: string
  search: string
  /** JSON as it was sent, or a form's raw text. */
  body: unknown
}

/** A statement as a test gives it: the rest is counted from its lines. */
export interface StatementSeed {
  id: string
  /** YYYY-MM. */
  month: string
  label?: string
  suggest?: CardStatement['suggest']
}

export interface CardServerOptions {
  /** May this person change things? False: a Viewer, who reads everything. */
  canCode?: boolean
  form?: Partial<CardForm>
  accounts?: readonly CardAccount[]
  lines?: readonly CardLine[]
  /** Left out: one statement for November 2026, holding every line. */
  statements?: readonly StatementSeed[]
  exports?: readonly CardExport[]
  /** Today in Melbourne, for "Overdue". */
  today?: string
  /** What the statement file would load, by what was sent with it. */
  preview?: (form: string) => CardStatementPreview | Response
  /** The lines a load adds. Left out: none (the load answers 409 `nothing_new`). */
  loads?: readonly CardLine[]
  /** What "Suggest codes" leaves the statement as. Default: running. */
  suggest?: CardStatement['suggest']
  accountsPreview?: CardAccountsPreview | Response
  /**
   * An answer instead of the server's own, by "METHOD /finance/card/...": a refusal, or a read
   * that never answers. Give nothing back to let the server answer.
   */
  instead?: Record<string, (sent: Sent) => Response | Promise<Response> | undefined>
}

export interface CardServer {
  sent: Sent[]
  lines: CardLine[]
  statements: StatementSeed[]
  exports: CardExport[]
  accounts: CardAccount[]
  /** Someone else changes a line: its version moves on. */
  change: (id: string, patch: Partial<CardLine>) => void
  /**
   * The suggestions end: the statement is ready, and these lines carry what came. `end` says how
   * else it ended: failed, or ready with a note.
   */
  finishSuggest: (
    id: string,
    lines?: readonly CardLine[],
    end?: Partial<CardStatement['suggest']>,
  ) => void
}

export function problem(status: number, code: string, title: string, detail: string): Response {
  return Response.json({ title, status, detail, code, request_id: 'R2D2C3PO' }, { status })
}

/** The requests of one kind, by the path after `/api/v1`. */
export function sent(server: CardServer, method: string, path: string): Sent[] {
  return server.sent.filter((one) => one.method === method && one.path === path)
}

/** A text field of a form that was sent, or null when it wasn't. */
export function field(body: unknown, name: string): string | null {
  const match = new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`).exec(String(body))
  return match ? (match[1] ?? '') : null
}

/** The name of the file a form was sent with. */
export function fileName(body: unknown): string | null {
  return /name="file"; filename="([^"]*)"/.exec(String(body))?.[1] ?? null
}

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

function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? ''} ${month.slice(0, 4)}`
}

/** The given working day (Monday to Friday) of the month after `month`, as YYYY-MM-DD. */
export function dueOn(month: string, workingDay: number): string {
  const day = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1))
  let left = workingDay
  for (;;) {
    const weekDay = day.getUTCDay()
    if (weekDay !== 0 && weekDay !== 6) left -= 1
    if (left <= 0) return day.toISOString().slice(0, 10)
    day.setUTCDate(day.getUTCDate() + 1)
  }
}

function cents(amount: string): number {
  return Math.round(Number(amount) * 100)
}

function dollars(total: number): string {
  return (total / 100).toFixed(2)
}

const STATUS_WORDS = { to_code: 'To code', coded: 'Coded', exported: 'Exported' } as const

export function cardServer(options: CardServerOptions = {}): CardServer {
  const canCode = options.canCode ?? true
  const today = options.today ?? '2026-12-03'
  /** How many exports this server has made. */
  let made = 0
  const server: CardServer = {
    sent: [],
    lines: (options.lines ?? []).map((one) => ({ ...one })),
    statements: [...(options.statements ?? [{ id: STATEMENT_ID, month: '2026-11' }])],
    exports: [...(options.exports ?? [])],
    accounts: [...(options.accounts ?? ACCOUNTS)],
    change: (id, patch) => {
      server.lines = server.lines.map((one) =>
        one.id === id ? { ...one, ...patch, version: one.version + 1 } : one,
      )
    },
    finishSuggest: (id, lines = [], end = {}) => {
      server.statements = server.statements.map((one) =>
        one.id === id
          ? {
              ...one,
              suggest: {
                status: 'ready',
                note: null,
                started_at: '2026-12-03T00:00:00Z',
                finished_at: '2026-12-03T00:00:20Z',
                ...end,
              },
            }
          : one,
      )
      for (const line of lines) server.change(line.id, line)
    },
  }
  if (options.statements === undefined && server.lines.length === 0) server.statements = []

  const formOut = (): CardForm => ({
    ...FORM,
    accounts_active: server.accounts.filter((one) => one.active).length,
    can_code: canCode,
    ...options.form,
  })

  /** A line as the server sends it to this reader: what they may do, and whether a receipt is missing. */
  const out = (line: CardLine): CardLine => {
    const actions: CardLine['actions'] = []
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

  const countsOf = (lines: readonly CardLine[]) => ({
    to_code: lines.filter((one) => one.status === 'to_code').length,
    coded: lines.filter((one) => one.status === 'coded').length,
    exported: lines.filter((one) => one.status === 'exported').length,
  })

  const statsOf = (month: string, lines: readonly CardLine[]) => {
    const counts = countsOf(lines)
    const done = lines.length > 0 && counts.exported === lines.length
    const due = dueOn(month, formOut().export_working_day)
    return {
      counts,
      done,
      due_on: due,
      overdue: !done && today > due,
      missing_receipts: lines.filter((one) => out(one).missing_receipt).length,
      total: dollars(lines.reduce((sum, one) => sum + cents(one.amount), 0)),
      month: `${month}-01`,
      month_label: monthLabel(month),
    }
  }

  const monthOut = (month: string): CardMonth => {
    const lines = server.lines.filter((one) => one.month.startsWith(month))
    return {
      ...statsOf(month, lines),
      lines: lines.length,
      statements: server.statements.filter((one) => one.month === month).length,
      opens_on: `${month}-01`,
    }
  }

  const statementOut = (seed: StatementSeed): CardStatement => {
    const lines = server.lines.filter((one) => one.statement_id === seed.id)
    const stats = statsOf(seed.month, lines)
    return {
      ...stats,
      id: seed.id,
      label: seed.label ?? `${monthLabel(seed.month)} card statement`,
      line_count: lines.length,
      loaded_at: '2026-12-01T00:30:00Z',
      loaded_by: PAT,
      exported_at: stats.done ? '2026-12-02T03:00:00Z' : null,
      export_layout: stats.done ? 'xero' : null,
      can_delete: canCode && stats.counts.exported === 0,
      suggest: seed.suggest ?? { status: 'none', note: null, started_at: null, finished_at: null },
    }
  }

  const monthsOut = (): CardMonth[] =>
    [...new Set(server.statements.map((one) => one.month))]
      .toSorted()
      .toReversed()
      .map(monthOut)

  const linesOut = (query: URLSearchParams) => {
    const statuses = query.getAll('status')
    const text = (query.get('q') ?? '').toLowerCase()
    const matches = server.lines.map(out).filter((line) => {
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
      amount_total: dollars(sorted.reduce((sum, one) => sum + cents(one.amount), 0)),
      confirmable: sorted.filter((one) => one.actions.includes('confirm')).length,
      card_holders: [
        ...new Set(sorted.flatMap((one) => (one.card_holder ? [one.card_holder] : []))),
      ].toSorted(),
      can_code: canCode,
    }
  }

  const save = (next: CardLine): CardLine => {
    const saved = { ...next, version: next.version + 1 }
    server.lines = server.lines.map((one) => (one.id === saved.id ? saved : one))
    return out(saved)
  }

  const viewer = (): Response =>
    problem(403, 'viewer_read_only', 'View only', 'Viewers can look but not change things.')
  const lineGone = (): Response =>
    problem(404, 'card_line_not_found', "We can't find that card line", 'It may be deleted.')

  /** A batch: each line through `step`, which answers with the changed line or why not. */
  const batch = (
    refs: readonly CardLineRef[],
    step: (line: CardLine) => CardLine | CardSkipped['reason'],
  ) => {
    const done: CardLine[] = []
    const skipped: CardSkipped[] = []
    for (const ref of refs) {
      const line = server.lines.find((one) => one.id === ref.id)
      const result: CardLine | CardSkipped['reason'] = !line
        ? 'not_found'
        : line.status === 'exported'
          ? 'exported'
          : line.version !== ref.version
            ? 'changed'
            : step(line)
      if (typeof result === 'string') skipped.push({ id: ref.id, reason: result, detail: '' })
      else done.push(save(result))
    }
    return Response.json({ done, skipped })
  }

  const answer = (one: Sent, query: URLSearchParams): Response => {
    const { method, path, body } = one
    const write = method !== 'GET'
    if (write && !canCode) return viewer()
    if (path === `${CARD}/form`) return Response.json(formOut())
    if (path === `${CARD}/months`) return Response.json({ items: monthsOut() })
    if (path === `${CARD}/accounts`) {
      const items = server.accounts.filter((account) => account.active)
      return Response.json({
        items,
        total: items.length,
        active_total: items.length,
        limit: 500,
        offset: 0,
      })
    }
    if (path === `${CARD}/accounts/preview`) {
      const preview = options.accountsPreview ?? ACCOUNTS_PREVIEW
      return preview instanceof Response ? preview : Response.json(preview)
    }
    if (path === `${CARD}/accounts/load`) {
      const preview = options.accountsPreview ?? ACCOUNTS_PREVIEW
      if (preview instanceof Response) return preview
      server.accounts = [
        ...server.accounts,
        ...preview.sample.filter(
          (account) => !server.accounts.some((known) => known.code === account.code),
        ),
      ]
      return Response.json({
        layout: preview.layout,
        new: preview.new,
        changed: preview.changed,
        unchanged: preview.unchanged,
        switched_off: preview.switched_off,
        problems: preview.problems,
        problems_total: preview.problems_total,
        active_total: server.accounts.filter((account) => account.active).length,
      })
    }
    if (path === `${CARD}/statements/preview`) {
      const preview = options.preview ? options.preview(String(body)) : PREVIEW_READY
      return preview instanceof Response ? preview : Response.json(preview)
    }
    if (path === `${CARD}/statements/load`) {
      const loads = options.loads ?? []
      const fresh = loads.filter((line) => !server.lines.some((known) => known.id === line.id))
      if (fresh.length === 0) {
        return problem(
          409,
          'nothing_new',
          'Nothing new to load',
          'Every line of this file is loaded already.',
        )
      }
      const month = field(body, 'month') ?? fresh[0]?.month.slice(0, 7) ?? '2026-11'
      const id = fresh[0]?.statement_id ?? STATEMENT_ID
      const label = field(body, 'label')
      if (!server.statements.some((known) => known.id === id)) {
        server.statements.push({ id, month, ...(label ? { label } : {}) })
      }
      server.lines.push(...fresh.map((line) => ({ ...line })))
      const seed = server.statements.find((known) => known.id === id)
      const done: CardLoad = {
        statement: statementOut(seed ?? { id, month }),
        loaded: fresh.length,
        already_loaded: loads.length - fresh.length,
        problems: [],
        problems_total: 0,
        suggested_by_rule: fresh.filter((line) => line.suggestion?.by === 'rule').length,
        ai_started: false,
      }
      return Response.json(done, { status: 201 })
    }
    if (path === `${CARD}/statements`) {
      const month = query.get('month')
      const items = server.statements
        .filter((seed) => month === null || seed.month === month)
        .map(statementOut)
      return Response.json({ items, total: items.length, limit: 50, offset: 0 })
    }
    const suggest = /^\/finance\/card\/statements\/([^/]+)\/suggest$/.exec(path)
    if (suggest) {
      const seed = server.statements.find((known) => known.id === suggest[1])
      if (!seed) return problem(404, 'statement_not_found', "We can't find that statement", '')
      seed.suggest = options.suggest ?? {
        status: 'running',
        note: null,
        started_at: '2026-12-03T00:00:00Z',
        finished_at: null,
      }
      return Response.json(statementOut(seed))
    }
    const statement = /^\/finance\/card\/statements\/([^/]+)$/.exec(path)
    if (statement) {
      const seed = server.statements.find((known) => known.id === statement[1])
      if (!seed) return problem(404, 'statement_not_found', "We can't find that statement", '')
      if (method === 'DELETE') {
        if (!statementOut(seed).can_delete) {
          return problem(
            409,
            'statement_exported',
            'This statement has exported lines',
            'Undo the export first.',
          )
        }
        server.statements = server.statements.filter((known) => known.id !== seed.id)
        server.lines = server.lines.filter((line) => line.statement_id !== seed.id)
        return new Response(null, { status: 204 })
      }
      return Response.json(statementOut(seed))
    }
    if (path === `${CARD}/lines` && method === 'GET') return Response.json(linesOut(query))
    if (path === `${CARD}/lines/confirm`) {
      return batch((body as { lines: CardLineRef[] }).lines, (line) => {
        if (line.status !== 'to_code') return 'already_coded'
        const account = line.suggestion?.kind === 'sure' ? line.suggestion.account : null
        if (!account) return 'not_sure'
        if (!server.accounts.some((known) => known.code === account.code && known.active)) {
          return 'account_off'
        }
        return {
          ...line,
          status: 'coded',
          account,
          coded_by: PAT,
          coded_at: '2026-12-03T01:00:00Z',
        }
      })
    }
    if (path === `${CARD}/lines/uncode`) {
      return batch((body as { lines: CardLineRef[] }).lines, (line) =>
        line.status === 'coded'
          ? { ...line, status: 'to_code', account: null, coded_by: null, coded_at: null }
          : 'not_coded',
      )
    }
    const receipt = /^\/finance\/card\/lines\/([^/]+)\/receipt$/.exec(path)
    if (receipt) {
      const line = server.lines.find((known) => known.id === receipt[1])
      if (!line) return lineGone()
      if (method === 'PUT') {
        // The file's kind, as the form says it.
        const pdf = /Content-Type: application\/pdf/i.test(String(body))
        return Response.json(
          save({
            ...line,
            receipt: {
              content_type: pdf ? 'application/pdf' : 'image/jpeg',
              size_bytes: 2048,
              added_at: '2026-12-03T02:00:00Z',
              url: lineReceiptUrl(line.id),
            },
          }),
        )
      }
      if (method === 'DELETE') return Response.json(save({ ...line, receipt: null }))
      return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        headers: { 'Content-Type': 'image/jpeg' },
      })
    }
    const lineAt = /^\/finance\/card\/lines\/([^/]+)$/.exec(path)
    if (lineAt) {
      const line = server.lines.find((known) => known.id === lineAt[1])
      if (!line) return lineGone()
      if (method === 'GET') return Response.json(out(line))
      const patch = body as { version: number; account_code?: string; note?: string }
      if (line.status === 'exported') {
        return problem(409, 'line_exported', 'This line was exported', 'Undo the export first.')
      }
      if (line.version !== patch.version) {
        return problem(409, 'line_changed', 'This line changed', 'Someone else changed it.')
      }
      let next = line
      if (patch.account_code !== undefined) {
        if (patch.account_code === '') {
          next = { ...next, status: 'to_code', account: null, coded_by: null, coded_at: null }
        } else {
          const account = server.accounts.find((known) => known.code === patch.account_code)
          if (!account) {
            return problem(
              422,
              'account_not_found',
              "That account isn't on the list",
              'Pick an account from the list.',
            )
          }
          next = {
            ...next,
            status: 'coded',
            account,
            coded_by: PAT,
            coded_at: '2026-12-03T01:00:00Z',
          }
        }
      }
      if (patch.note !== undefined) next = { ...next, note: patch.note === '' ? null : patch.note }
      return Response.json(save(next))
    }
    if (path === `${CARD}/exports` && method === 'GET') {
      const month = query.get('month')
      const items = server.exports.filter((made) => month === null || made.month.startsWith(month))
      return Response.json({ items, total: items.length, limit: 50, offset: 0 })
    }
    if (path === `${CARD}/exports` && method === 'POST') {
      const asked = body as { month: string; layout?: 'xero' | 'myob' }
      const coded = server.lines.filter(
        (line) => line.month.startsWith(asked.month) && line.status === 'coded',
      )
      if (coded.length === 0) {
        return problem(
          409,
          'nothing_to_export',
          'Nothing to export',
          'No line of this month is coded and waiting.',
        )
      }
      const layout = asked.layout ?? formOut().export_layout
      // A new id each time, apart from the fixtures' own export.
      made += 1
      const id = `eeeeeeee-0000-4000-8000-0000000001${String(made).padStart(2, '0')}`
      const file: CardExport = {
        id,
        month: `${asked.month}-01`,
        month_label: monthLabel(asked.month),
        layout,
        line_count: coded.length,
        total: dollars(coded.reduce((sum, line) => sum + cents(line.amount), 0)),
        made_at: '2026-12-03T03:00:00Z',
        made_by: PAT,
        file_name: `card-coding-${asked.month}-${layout}.csv`,
        url: `${API}${CARD}/exports/${id}/file`,
      }
      server.exports.unshift(file)
      for (const line of coded) save({ ...line, status: 'exported', export_id: id })
      return Response.json(file, { status: 201 })
    }
    const exportAt = /^\/finance\/card\/exports\/([^/]+)\/(file|undo)$/.exec(path)
    if (exportAt) {
      const made = server.exports.find((known) => known.id === exportAt[1])
      if (!made) return problem(404, 'export_not_found', "We can't find that export", '')
      if (exportAt[2] === 'file') {
        return new Response('Date,Description,Amount,Account\n', {
          headers: { 'Content-Type': 'text/csv' },
        })
      }
      const lines = server.lines.filter((line) => line.export_id === made.id)
      for (const line of lines) save({ ...line, status: 'coded', export_id: null })
      server.exports = server.exports.filter((known) => known.id !== made.id)
      return Response.json({ lines: lines.length, month: made.month })
    }
    return Response.json({ title: 'Not found', status: 404 }, { status: 404 })
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const path = url.pathname.startsWith(API) ? url.pathname.slice(API.length) : url.pathname
      const text = request.method === 'GET' ? '' : await request.text()
      let body: unknown = text
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        body = text
      }
      const one: Sent = { method: request.method, path, search: url.search, body }
      server.sent.push(one)
      const own = await options.instead?.[`${request.method} ${path}`]?.(one)
      return own ?? answer(one, url.searchParams)
    }),
  )
  return server
}
