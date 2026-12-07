/**
 * Finance's Card coding (PLAN-V35 Part 3, choices 20 to 25): its reads and its changes. A file of
 * its own beside `./finance` (Claims), out of `./index`, which is in the first visit: only the
 * Card coding page, Home's card line and the late prefetch load it.
 *
 * - **Every route needs the "Code the card statement" tick.** A Viewer with it reads everything
 *   and changes nothing (the server says so in `can_code` and in each line's `actions`).
 * - **A file goes as a form:** the account list, a card statement (with which column is which, how
 *   a spend is written, the month and a name) and a line's receipt.
 * - **Money is text** both ways, like "27.40": nothing here makes a number of it. A spend is above
 *   zero and a refund below.
 * - **A month is YYYY-MM** where the server filters by it, and its first day ("2026-11-01") where
 *   the server sends one back. `monthText` turns the second into the first.
 * - **A line carries its `version`.** Each change sends the one that was read, so a line someone
 *   else changed first is refused (409 `line_changed`) and never silently overwritten.
 * - **After a change** (`cardChanged`) the lines, the month's counts, the statements and the
 *   exports are read again, and so are Reporting's Card coding report and Today's items. All of it
 *   is free: our own tables. Only "Suggest codes" may ask Claude, on the server, in the background.
 *
 * Every key starts with `finance`, then `card` (`financeKeys.card`).
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import { queryKeys } from '../query'
import type { QueryOf, Schemas } from '../types'
import { refreshAiWork } from './ai-work'
import { todayItemsChanged } from './assistant'
import { financeKeys, receiptForm } from './finance'

export type CardForm = Schemas['CardFormOut']
export type CardAccount = Schemas['CardAccountOut']
export type CardAccounts = Schemas['CardAccountsOut']
export type CardAccountsPreview = Schemas['CardAccountsPreviewOut']
export type CardAccountsLoad = Schemas['CardAccountsLoadOut']
export type CardMonth = Schemas['CardMonthOut']
export type CardStatement = Schemas['CardStatementOut']
export type CardStatementPreview = Schemas['CardStatementPreviewOut']
export type CardLoad = Schemas['CardLoadOut']
export type CardLine = Schemas['CardLineOut']
export type CardLineStatus = CardLine['status']
export type CardLineAction = CardLine['actions'][number]
export type CardSuggestion = Schemas['CardSuggestionOut']
export type CardLines = Schemas['CardLinesOut']
export type CardCounts = Schemas['CardCountsOut']
export type CardBatch = Schemas['CardBatchOut']
export type CardSkipped = Schemas['CardSkippedOut']
export type CardLineRef = Schemas['CardLineRef']
export type CardExport = Schemas['CardExportOut']
export type CardLayout = CardExport['layout']
export type CardUndo = Schemas['CardUndoOut']
export type CardFileProblem = Schemas['CardFileProblem']
export type CardSpendSign = CardStatementPreview['spends_are']

export type CardLinesQuery = NonNullable<QueryOf<'card_lines_list'>>

/** How many lines a page of the list holds (the server's own default). */
export const CARD_PAGE = 50
/** The most lines one confirm or one "back to To code" takes (the server's `CARD_BATCH_MAX`). */
export const CARD_BATCH_MAX = 200
/** The most accounts one read gives (the server's limit): the whole list, for the picker. */
const ACCOUNTS_MAX = 500
/** How often a statement is read again while its suggestions run. */
export const SUGGEST_POLL_MS = 3_000

/** "2026-11-01" (or "2026-11") as the filters take a month: "2026-11". */
export function monthText(month: string): string {
  return month.slice(0, 7)
}

export const cardKeys = {
  all: financeKeys.card,
  form: () => [...financeKeys.card(), 'form'] as const,
  months: () => [...financeKeys.card(), 'months'] as const,
  accounts: () => [...financeKeys.card(), 'accounts'] as const,
  statements: (month: string | null) => [...financeKeys.card(), 'statements', month] as const,
  lines: () => [...financeKeys.card(), 'lines'] as const,
  lineList: (query: CardLinesQuery) => [...financeKeys.card(), 'lines', query] as const,
  line: (id: string) => [...financeKeys.card(), 'line', id] as const,
  exports: (month: string | null) => [...financeKeys.card(), 'exports', month] as const,
}

// --- Reads ----------------------------------------------------------------------------------------

/** Whether I may change things, the limits, the export's layout and whether AI may be asked. */
export function cardFormQueryOptions() {
  return queryOptions({
    queryKey: cardKeys.form(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/finance/card/form', { signal })),
    staleTime: 60_000,
  })
}

export function useCardForm(enabled = true) {
  return useQuery({ ...cardFormQueryOptions(), enabled })
}

/** The months that have a statement, the newest first, each with its counts and its due day. */
export function cardMonthsQueryOptions() {
  return queryOptions({
    queryKey: cardKeys.months(),
    queryFn: async ({ signal }) => unwrap(await api.GET('/finance/card/months', { signal })),
  })
}

export function useCardMonths(enabled = true) {
  return useQuery({ ...cardMonthsQueryOptions(), enabled })
}

/** The accounts that can be picked, by code: the whole list, read once for the picker. */
export function useCardAccounts(enabled = true) {
  return useQuery({
    queryKey: cardKeys.accounts(),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/finance/card/accounts', {
          params: { query: { active: true, limit: ACCOUNTS_MAX } },
          signal,
        }),
      ),
    enabled,
    staleTime: 5 * 60_000,
  })
}

/**
 * A month's loaded statements, each with where its suggestions stand. While one is being
 * suggested for, they are read again every few seconds, until it ends.
 */
export function useCardStatements(month: string | null, enabled = true) {
  return useQuery({
    queryKey: cardKeys.statements(month),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/finance/card/statements', {
          params: { query: month === null ? {} : { month } },
          signal,
        }),
      ),
    enabled: enabled && month !== null,
    refetchInterval: (query) =>
      query.state.data?.items.some((one) => one.suggest.status === 'running') === true
        ? SUGGEST_POLL_MS
        : false,
  })
}

/** A page of card lines, with the list's own filters. */
export function cardLinesQueryOptions(query: CardLinesQuery) {
  return queryOptions({
    queryKey: cardKeys.lineList(query),
    queryFn: async ({ signal }) =>
      unwrap(await api.GET('/finance/card/lines', { params: { query }, signal })),
  })
}

/** The page on screen stays while the next one loads (another filter, another page). */
export function useCardLines(query: CardLinesQuery, enabled = true) {
  return useQuery({ ...cardLinesQueryOptions(query), placeholderData: keepPreviousData, enabled })
}

/** One line as it is now. A line the list already holds shows at once. */
export function useCardLine(id: string | null, known?: CardLine) {
  return useQuery({
    queryKey: cardKeys.line(id ?? ''),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/finance/card/lines/{line_id}', {
          params: { path: { line_id: id ?? '' } },
          signal,
        }),
      ),
    enabled: id !== null,
    // A line that isn't there any more stays so: no second try.
    retry: false,
    placeholderData: known && known.id === id ? known : undefined,
  })
}

/** A month's exports, the newest first. */
export function useCardExports(month: string | null, enabled = true) {
  return useQuery({
    queryKey: cardKeys.exports(month),
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/finance/card/exports', {
          params: { query: month === null ? {} : { month } },
          signal,
        }),
      ),
    enabled: enabled && month !== null,
  })
}

/** Every line that matches, a page at a time, for "Confirm 42 codes" with nothing picked. */
export async function fetchCardLines(query: CardLinesQuery): Promise<CardLines> {
  return unwrap(await api.GET('/finance/card/lines', { params: { query } }))
}

// --- After a change -------------------------------------------------------------------------------

/**
 * After any change to a statement, a line or an export: everything of Card coding is read again
 * (the lines, the months' counts, the statements, the exports), and so are Reporting's Card coding
 * report, the list of reports with its headline, and Today's items. A line the server answered
 * with is kept at once, so its panel shows the change without a wait.
 */
export function cardChanged(client: QueryClient, changed: readonly CardLine[] = []): void {
  for (const line of changed) {
    client.setQueryData(cardKeys.line(line.id), line)
  }
  void client.invalidateQueries({ queryKey: cardKeys.all() })
  void client.invalidateQueries({ queryKey: queryKeys.dashboards.all })
  todayItemsChanged(client)
}

// --- Files ----------------------------------------------------------------------------------------

/** Which column is which: `date`, `description`, `amount` and, if there is one, `card_holder`. */
export type CardColumns = Record<string, string>

/** What goes beside a statement's file. Left out: the server's own (remembered, else a guess). */
export interface StatementAsk {
  file: File
  columns: CardColumns | null
  spendsAre: CardSpendSign | null
  /** YYYY-MM. */
  month: string | null
  /** A name for it, on a load only. */
  label?: string | null
}

/** The form a statement goes in. Exported so a test can read it back. */
export function statementForm(ask: StatementAsk): FormData {
  const form = new FormData()
  form.append('file', ask.file, ask.file.name)
  if (ask.columns !== null) form.append('columns', JSON.stringify(ask.columns))
  if (ask.spendsAre !== null) form.append('spends_are', ask.spendsAre)
  if (ask.month !== null) form.append('month', ask.month)
  const label = ask.label?.trim() ?? ''
  if (label !== '') form.append('label', label)
  return form
}

/** What loading this statement would do. Nothing is saved. */
export function usePreviewStatement() {
  return useMutation<CardStatementPreview, ApiProblem, StatementAsk>({
    mutationFn: async (ask) =>
      unwrap(
        await api.POST('/finance/card/statements/preview', {
          // The typed body names the file; the real form carries it.
          body: { file: ask.file.name },
          bodySerializer: () => statementForm({ ...ask, label: null }),
        }),
      ),
  })
}

/** Loads the statement's new lines. The same file twice loads nothing twice (409 `nothing_new`). */
export function useLoadStatement() {
  const client = useQueryClient()
  return useMutation<CardLoad, ApiProblem, StatementAsk>({
    mutationFn: async (ask) =>
      unwrap(
        await api.POST('/finance/card/statements/load', {
          body: { file: ask.file.name },
          bodySerializer: () => statementForm(ask),
        }),
      ),
    onSuccess: (done) => {
      cardChanged(client)
      if (done.ai_started) refreshAiWork(client)
    },
  })
}

/** What loading this account list would do. Nothing is saved. */
export function usePreviewAccounts() {
  return useMutation<CardAccountsPreview, ApiProblem, { file: File }>({
    mutationFn: async ({ file }) =>
      unwrap(
        await api.POST('/finance/card/accounts/preview', {
          body: { file: file.name },
          bodySerializer: () => receiptForm(file),
        }),
      ),
  })
}

/** Loads the account list: new accounts added, changed ones updated, missing ones switched off. */
export function useLoadAccounts() {
  const client = useQueryClient()
  return useMutation<CardAccountsLoad, ApiProblem, { file: File }>({
    mutationFn: async ({ file }) =>
      unwrap(
        await api.POST('/finance/card/accounts/load', {
          body: { file: file.name },
          bodySerializer: () => receiptForm(file),
        }),
      ),
    onSuccess: () => {
      cardChanged(client)
    },
  })
}

// --- A statement ----------------------------------------------------------------------------------

/** Starts the suggestions for a statement's lines, in the background. A second click starts nothing. */
export function useSuggestCodes() {
  const client = useQueryClient()
  return useMutation<CardStatement, ApiProblem, { id: string }>({
    mutationFn: async ({ id }) =>
      unwrap(
        await api.POST('/finance/card/statements/{statement_id}/suggest', {
          params: { path: { statement_id: id } },
        }),
      ),
    onSuccess: () => {
      cardChanged(client)
      refreshAiWork(client)
    },
  })
}

/** Deletes a statement loaded by mistake, with its lines. Refused once a line is exported. */
export function useDeleteStatement() {
  const client = useQueryClient()
  return useMutation<null, ApiProblem, { id: string }>({
    mutationFn: async ({ id }) => {
      unwrap(
        await api.DELETE('/finance/card/statements/{statement_id}', {
          params: { path: { statement_id: id } },
        }),
      )
      return null
    },
    onSuccess: () => {
      cardChanged(client)
    },
  })
}

// --- Lines ----------------------------------------------------------------------------------------

export interface LineChange {
  id: string
  version: number
  /** The account's code. An empty one takes the line back to To code. Left out: no change. */
  accountCode?: string
  /** An empty note takes the note away. Left out: no change. */
  note?: string
}

/** Codes a line, or changes its note. Only what is sent changes. */
export function useChangeLine() {
  const client = useQueryClient()
  return useMutation<CardLine, ApiProblem, LineChange>({
    mutationFn: async ({ id, version, accountCode, note }) =>
      unwrap(
        await api.PATCH('/finance/card/lines/{line_id}', {
          params: { path: { line_id: id } },
          body: {
            version,
            ...(accountCode === undefined ? {} : { account_code: accountCode }),
            ...(note === undefined ? {} : { note }),
          },
        }),
      ),
    onSuccess: (line) => {
      cardChanged(client, [line])
    },
  })
}

/** Codes each line to its own sure suggestion: "Confirm 42 codes". */
export function useConfirmLines() {
  const client = useQueryClient()
  return useMutation<CardBatch, ApiProblem, { lines: CardLineRef[] }>({
    mutationFn: async ({ lines }) =>
      unwrap(await api.POST('/finance/card/lines/confirm', { body: { lines } })),
    onSuccess: (batch) => {
      cardChanged(client, batch.done)
    },
  })
}

/** Takes coded lines back to To code: the Undo of a confirm. */
export function useUncodeLines() {
  const client = useQueryClient()
  return useMutation<CardBatch, ApiProblem, { lines: CardLineRef[] }>({
    mutationFn: async ({ lines }) =>
      unwrap(await api.POST('/finance/card/lines/uncode', { body: { lines } })),
    onSuccess: (batch) => {
      cardChanged(client, batch.done)
    },
  })
}

/** Adds a line's receipt, or swaps the one it has. An exported line takes one too. */
export function usePutLineReceipt() {
  const client = useQueryClient()
  return useMutation<CardLine, ApiProblem, { id: string; file: File }>({
    mutationFn: async ({ id, file }) =>
      unwrap(
        await api.PUT('/finance/card/lines/{line_id}/receipt', {
          params: { path: { line_id: id } },
          body: { file: file.name },
          bodySerializer: () => receiptForm(file),
        }),
      ),
    onSuccess: (line) => {
      cardChanged(client, [line])
    },
  })
}

export function useRemoveLineReceipt() {
  const client = useQueryClient()
  return useMutation<CardLine, ApiProblem, { id: string }>({
    mutationFn: async ({ id }) =>
      unwrap(
        await api.DELETE('/finance/card/lines/{line_id}/receipt', {
          params: { path: { line_id: id } },
        }),
      ),
    onSuccess: (line) => {
      cardChanged(client, [line])
    },
  })
}

// --- Exports --------------------------------------------------------------------------------------

/** Exports every Coded line of a month, and locks those lines. `month` is YYYY-MM. */
export function useMakeExport() {
  const client = useQueryClient()
  return useMutation<CardExport, ApiProblem, { month: string; layout: CardLayout }>({
    mutationFn: async ({ month, layout }) =>
      unwrap(await api.POST('/finance/card/exports', { body: { month, layout } })),
    onSuccess: () => {
      cardChanged(client)
    },
  })
}

/** Takes an export's lines back to Coded, and removes the export. */
export function useUndoExport() {
  const client = useQueryClient()
  return useMutation<CardUndo, ApiProblem, { id: string }>({
    mutationFn: async ({ id }) =>
      unwrap(
        await api.POST('/finance/card/exports/{export_id}/undo', {
          params: { path: { export_id: id } },
        }),
      ),
    onSuccess: () => {
      cardChanged(client)
    },
  })
}

export interface ExportFile {
  blob: Blob
  filename: string
}

/** The export's own file name, with only safe letters kept, or a plain one. */
export function exportFileName(name: string | null | undefined): string {
  const safe = (name ?? '').replace(/[^A-Za-z0-9._-]/g, '').replace(/^\.+/, '')
  return safe.toLowerCase().endsWith('.csv') ? safe : 'card-coding.csv'
}

/** An export's file, as CSV: the same export always gives the same file. Throws the `ApiProblem`. */
export async function fetchExportFile(made: Pick<CardExport, 'id' | 'file_name'>): Promise<ExportFile> {
  const result = await api.GET('/finance/card/exports/{export_id}/file', {
    params: { path: { export_id: made.id } },
    parseAs: 'blob',
  })
  return { blob: unwrap(result), filename: exportFileName(made.file_name) }
}
