/**
 * Card coding (PLAN-V35 T3-4, choices 20 to 25): the company card statement, a line at a time,
 * for a person with the "Code the card statement" tick. Nothing here is sent to the accounts:
 * the month ends as a file that Finance imports in Xero or MYOB.
 *
 * - **Top to bottom:** the title, with "Load the account list" and "Load the card statement"; the
 *   month's box (`./month.tsx`: which month, where it stands, its statements and its export); the
 *   filters; what the last batch left as it was; the lines; the pager.
 * - **The filters are the address** (`./address.ts`), by the server's own names, so Today's and
 *   Reporting's links open the lines their number counted, and Back steps through each change.
 *   With no month in the address, the newest month with a statement shows.
 * - **The work is done in the list:** a sure suggestion has Accept, a question has its two
 *   answers, and a line with neither has "Pick a code", which opens the line's panel on the
 *   account picker. The panel (`?line=`) also holds the note and the receipt.
 * - **"Confirm 42 codes"** confirms every matching line with a sure code (200 a go), or only the
 *   picked ones. "Take 3 lines back to To code" is its opposite, for picked lines. What a batch
 *   left as it was stays on the page, line by line, with why in plain words, until it is hidden.
 * - **One Navy button, the next step:** load the account list, then load the statement, then
 *   confirm the sure codes, then export the month.
 * - **View only:** a Viewer with the tick reads everything and downloads an export again, and has
 *   no other buttons. The page says so once, at the top.
 * - **States:** a still skeleton the size of the rows, what to load first with nothing loaded,
 *   "No lines match." with a way back to all of them, a failure in plain words with Try again,
 *   and "Not open to you" without the tick.
 */
import { CreditCard, Eye } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import {
  CARD_BATCH_MAX,
  CARD_PAGE,
  monthText,
  useCardForm,
  useCardLines,
  useCardMonths,
  useCardStatements,
  type CardLine,
  type CardLines,
} from '@/api/hooks/finance-card'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { PageHeader } from '@/components/page-header'
import { Pager } from '@/components/pager'
import { PanelFrame } from '@/components/panel-frame'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMonthYear, formatShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { CARD_PATH } from '../paths'
import {
  cardQuery,
  isFiltered,
  NO_FILTERS,
  readCard,
  writeCard,
  type CardAddress,
  type LoadSheet,
} from './address'
import { CardFilters } from './filters'
import { LinePanel } from './line-panel'
import { LoadAccounts } from './load-accounts'
import { LoadStatement } from './load-statement'
import { MonthBox } from './month'
import { focusAfterNoticeUndo } from './notice-focus'
import { LineRow, LineRowSkeleton, type LineActions } from './row'
import { useCode, type SkippedLine } from './use-code'
import {
  A_LINE,
  ACCOUNTS_LEAD,
  CARD_CODING,
  CARD_PURPOSE,
  confirmMore,
  confirmWords,
  LINES_FAILED,
  LINES_LABEL,
  LOAD_ACCOUNTS,
  LOAD_STATEMENT,
  LOADING_LINES,
  LOADING_PAGE,
  matchWords,
  NO_ACCOUNTS_NEXT,
  NO_ACCOUNTS_TITLE,
  NO_ACCOUNTS_VIEWER,
  NO_MATCH,
  NO_MATCH_NEXT,
  NO_STATEMENT_NEXT,
  NO_STATEMENT_TITLE,
  NO_STATEMENT_VIEWER,
  noStatementFor,
  PAGE_FAILED,
  PICK_ALL,
  pickedWords,
  pickOne,
  SHOW_ALL,
  SKIPPED_CLOSE,
  skippedTitle,
  skipWords,
  STATEMENT_LEAD,
  uncodeWords,
  VIEW_ONLY,
} from './words'

/** The button that opens a file's sheet, to give the focus back to as the sheet closes. */
function loadButton(sheet: LoadSheet | null): HTMLElement | null {
  if (sheet === null) return null
  return (
    document.querySelector<HTMLElement>(`[data-load="${sheet}"]`) ??
    document.querySelector<HTMLElement>('[data-load]') ??
    document.querySelector<HTMLElement>('[data-slot="month-pick"]')
  )
}

/** The row's link, to give the focus back to as its line's panel closes. */
function rowLink(id: string | null): HTMLElement | null {
  if (id === null) return null
  return document.querySelector<HTMLElement>(`[data-line-row="${CSS.escape(id)}"] a`)
}

/** The open side panel or sheet (a line, or a file to load), which holds the focus while open. */
function openPanel(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"][data-state="open"]')
}

function canBatch(line: CardLine): boolean {
  return line.actions.includes('confirm') || line.actions.includes('uncode')
}

export default function CardCodingPage() {
  return (
    <FeatureGuard feature="finance.card_coding" page={CARD_CODING}>
      <CardCoding />
    </FeatureGuard>
  )
}

function LoadButton({
  sheet,
  main = false,
  onOpen,
}: {
  sheet: LoadSheet
  /** The page's next step: the Navy button. */
  main?: boolean
  onOpen: (sheet: LoadSheet) => void
}) {
  return (
    <Button
      type="button"
      variant={main ? 'default' : 'outline'}
      data-load={sheet}
      className="touch:h-11"
      onClick={() => {
        onOpen(sheet)
      }}
    >
      {sheet === 'statement' ? LOAD_STATEMENT : LOAD_ACCOUNTS}
    </Button>
  )
}

function CardCoding() {
  const [params, setParams] = useSearchParams()
  const address = readCard(params)
  const form = useCardForm()
  const months = useCardMonths()
  const monthList = months.data?.items ?? []
  const newest = monthList[0]
  // The month on screen: the address's, else the newest with a statement.
  const month = address.month ?? (newest ? monthText(newest.month) : null)
  const info = monthList.find((one) => monthText(one.month) === month)
  const hasStatement = info !== undefined
  const canCode = form.data?.can_code === true

  const list = useCardLines(cardQuery(address, month), hasStatement)
  const page = list.data
  const items = page?.items ?? []
  const statements = useCardStatements(month, hasStatement)
  const statementLabel =
    statements.data?.items.find((one) => one.id === address.statement)?.label ?? null

  // The list of lines: it takes the focus when the control that had it is gone.
  const lines = useRef<HTMLElement>(null)
  const code = useCode(
    (id) => items.find((one) => one.id === id)?.description ?? null,
    // A notice's Undo goes with its notice: the open panel, else the line's row, else the list
    // takes the focus, so it never falls to the top of the page.
    (ids) => {
      focusAfterNoticeUndo(() => [openPanel(), rowLink(ids[0] ?? null), lines.current])
    },
  )

  // The picked lines, for the list that is on screen: another filter or page starts with none.
  const listKey = writeCard(params, { line: null, load: null }).toString()
  const [picked, setPicked] = useState<{ of: string; ids: ReadonlySet<string> }>({
    of: listKey,
    ids: new Set(),
  })
  const pickedIds = picked.of === listKey ? picked.ids : new Set<string>()
  const setIds = (ids: ReadonlySet<string>): void => {
    setPicked({ of: listKey, ids })
  }

  // The line opened last: its row gets the focus back as the panel closes.
  const [lastLine, setLastLine] = useState(address.line)
  if (address.line !== null && address.line !== lastLine) setLastLine(address.line)
  // The line whose panel opened on its account picker (a row's "Pick a code").
  const [pickingFor, setPickingFor] = useState<string | null>(null)
  // The sheet opened last: its button gets the focus back as the sheet closes.
  const [lastLoad, setLastLoad] = useState(address.load)
  if (address.load !== null && address.load !== lastLoad) setLastLoad(address.load)

  // The month of a statement just loaded: the page opens it as the sheet closes.
  const loadedMonth = useRef<string | null>(null)

  const change = (next: Partial<CardAddress>, replace = false): void => {
    setParams((current) => writeCard(current, next), { replace, preventScrollReset: true })
  }
  /** A filter changed: the list starts from its first page again. */
  const filter = (next: Partial<CardAddress>): void => {
    change({ ...next, page: 1 })
  }
  const openLoad = (sheet: LoadSheet): void => {
    change({ load: sheet, line: null })
  }
  /** A number's link: this month's lines with only these filters. */
  const hrefFor = (filters: Partial<CardAddress>): string => {
    const next = writeCard(new URLSearchParams(), {
      month,
      sort: address.sort,
      ...NO_FILTERS,
      ...filters,
    })
    return `${CARD_PATH}?${next.toString()}`
  }

  // After a change the pressed button may be gone (the line left the list, nothing is left to
  // confirm): once the list is read again, the list itself takes the focus, so the keyboard
  // carries on from there and not from the top of the page.
  const refocus = useRef(false)
  const isFetching = list.isFetching
  useEffect(() => {
    if (!refocus.current || isFetching) return
    refocus.current = false
    const active = document.activeElement
    if (active === null || active === document.body || !active.isConnected) lines.current?.focus()
  }, [isFetching, list.dataUpdatedAt])
  const changing = (): void => {
    refocus.current = true
  }

  // A deleted statement can take its month with it, and the control that had the focus: the
  // page's next step (a "Load" button, else the month's pick) takes the focus then.
  const monthCount = monthList.length
  const monthsBefore = useRef(monthCount)
  useEffect(() => {
    const fewer = monthCount < monthsBefore.current
    monthsBefore.current = monthCount
    if (!fewer) return
    const active = document.activeElement
    if (active === null || active === document.body || !active.isConnected) {
      document.querySelector<HTMLElement>('[data-load], [data-slot="month-pick"]')?.focus()
    }
  }, [monthCount])

  const pickable = canCode ? items.filter(canBatch) : []
  const chosen = pickable.filter((line) => pickedIds.has(line.id))
  const toConfirm = chosen.filter((line) => line.actions.includes('confirm'))
  const toUncode = chosen.filter((line) => line.actions.includes('uncode'))
  // With nothing picked, "Confirm" takes every matching line with a sure code, 200 a go.
  const sure = page?.confirmable ?? 0
  const confirmCount = chosen.length > 0 ? toConfirm.length : Math.min(sure, CARD_BATCH_MAX)
  const known = items.find((line) => line.id === address.line)

  const acts: LineActions | undefined = canCode
    ? {
        busy: code.busy,
        accept: (line) => {
          changing()
          code.accept(line, 'row')
        },
        code: (line, account) => {
          changing()
          code.code(line, account, 'row')
        },
        pick: (line) => {
          setPickingFor(line.id)
          change({ line: line.id }, true)
        },
      }
    : undefined

  const header = (actions?: ReactNode) => (
    <PageHeader title={CARD_CODING} description={CARD_PURPOSE} icon={CreditCard} actions={actions} />
  )
  const sheets = (
    <>
      <PanelFrame
        open={address.load === 'statement' && canCode}
        onClose={() => {
          // One change of the address: a second one in the same moment would undo the first.
          const loaded = loadedMonth.current
          loadedMonth.current = null
          change(loaded ? { ...NO_FILTERS, month: loaded, load: null } : { load: null }, true)
        }}
        title={LOAD_STATEMENT}
        description={STATEMENT_LEAD}
        slot="load-statement"
        returnFocus={() => loadButton(lastLoad)}
      >
        {address.load === 'statement' && canCode ? (
          <LoadStatement
            maxBytes={form.data?.statement_max_bytes ?? 0}
            month={hasStatement ? null : address.month}
            onLoaded={(statement) => {
              // Its month opens, with every line of it, as the sheet closes.
              loadedMonth.current = monthText(statement.month)
            }}
          />
        ) : null}
      </PanelFrame>
      <PanelFrame
        open={address.load === 'accounts' && canCode}
        onClose={() => {
          change({ load: null }, true)
        }}
        title={LOAD_ACCOUNTS}
        description={ACCOUNTS_LEAD}
        slot="load-accounts"
        returnFocus={() => loadButton(lastLoad)}
      >
        {address.load === 'accounts' && canCode ? (
          <LoadAccounts maxBytes={form.data?.accounts_max_bytes ?? 0} />
        ) : null}
      </PanelFrame>
    </>
  )

  if (form.isPending || months.isPending) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <Pending label={LOADING_PAGE}>
          <div className="flex flex-col gap-6">
            <Skeleton className="h-44 w-full rounded-lg" />
            <ul className="@container/lines divide-y rounded-lg border bg-card">
              {Array.from({ length: 5 }, (_, index) => (
                <LineRowSkeleton key={index} />
              ))}
            </ul>
          </div>
        </Pending>
      </div>
    )
  }
  if (form.isError || months.isError) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <ErrorState
          error={form.error ?? months.error}
          context={PAGE_FAILED}
          onRetry={() => {
            if (form.isError) void form.refetch()
            if (months.isError) void months.refetch()
          }}
        />
      </div>
    )
  }

  const viewOnly = !canCode ? (
    <p
      data-slot="view-only"
      className="flex items-start gap-2 rounded-lg border bg-secondary p-3 text-ui"
    >
      <Eye aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      {VIEW_ONLY}
    </p>
  ) : null

  // Nothing is loaded yet: the account list comes first, then a statement.
  if (month === null) {
    const noAccounts = form.data.accounts_active === 0
    return (
      <div className="flex flex-col gap-6">
        {header(
          canCode && !noAccounts ? <LoadButton sheet="accounts" onOpen={openLoad} /> : undefined,
        )}
        {viewOnly}
        {noAccounts ? (
          <EmptyState
            icon={CreditCard}
            title={NO_ACCOUNTS_TITLE}
            description={canCode ? NO_ACCOUNTS_NEXT : NO_ACCOUNTS_VIEWER}
            action={canCode ? <LoadButton sheet="accounts" main onOpen={openLoad} /> : undefined}
          />
        ) : (
          <EmptyState
            icon={CreditCard}
            title={NO_STATEMENT_TITLE}
            description={canCode ? NO_STATEMENT_NEXT : NO_STATEMENT_VIEWER}
            action={canCode ? <LoadButton sheet="statement" main onOpen={openLoad} /> : undefined}
          />
        )}
        {sheets}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {header(
        canCode ? (
          <div className="flex flex-wrap gap-2">
            <LoadButton sheet="accounts" onOpen={openLoad} />
            {hasStatement ? <LoadButton sheet="statement" onOpen={openLoad} /> : null}
          </div>
        ) : undefined,
      )}
      {viewOnly}

      <MonthBox
        month={month}
        months={monthList}
        form={form.data}
        statement={address.statement}
        onMonth={(next) => {
          // Another month: its own lines, from the first page. The step and the order stay.
          change({ month: next, statement: null, page: 1, line: null })
        }}
        hrefFor={hrefFor}
      />

      {hasStatement ? (
        <>
          <CardFilters
            address={address}
            page={page}
            statementLabel={statementLabel}
            onFilter={filter}
          />

          {code.skipped.length > 0 ? (
            <SkippedBox skipped={code.skipped} onHide={code.clearSkipped} />
          ) : null}

          <section
            ref={lines}
            tabIndex={-1}
            aria-label={LINES_LABEL}
            data-slot="card-lines-section"
            className="flex flex-col gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
          >
            {list.isPending ? (
              <Pending label={LOADING_LINES}>
                <div className="flex flex-col gap-3">
                  <div className="h-9 touch:h-11" />
                  <ul className="@container/lines divide-y rounded-lg border bg-card">
                    {Array.from({ length: 6 }, (_, index) => (
                      <LineRowSkeleton key={index} />
                    ))}
                  </ul>
                </div>
              </Pending>
            ) : list.isError ? (
              <ErrorState
                error={list.error}
                context={LINES_FAILED}
                onRetry={() => {
                  void list.refetch()
                }}
              />
            ) : page && items.length > 0 ? (
              <>
                <ListBar
                  page={page}
                  pickable={pickable.length}
                  picked={chosen.length}
                  note={
                    chosen.length === 0 && canCode && sure > CARD_BATCH_MAX
                      ? confirmMore(sure, CARD_BATCH_MAX)
                      : null
                  }
                  onPickAll={(all) => {
                    setIds(all ? new Set(pickable.map((line) => line.id)) : new Set())
                  }}
                >
                  {canCode && confirmCount > 0 ? (
                    <Button
                      type="button"
                      className="touch:h-11"
                      disabled={code.busy}
                      aria-busy={code.busy || undefined}
                      onClick={() => {
                        changing()
                        const done = (): void => {
                          setIds(new Set())
                        }
                        if (chosen.length > 0) {
                          code.confirm(
                            toConfirm.map((line) => ({ id: line.id, version: line.version })),
                            done,
                          )
                        } else {
                          code.confirmAll(cardQuery({ ...address, page: 1 }, month), done)
                        }
                      }}
                    >
                      {confirmWords(confirmCount)}
                    </Button>
                  ) : null}
                  {toUncode.length > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="touch:h-11"
                      disabled={code.busy}
                      onClick={() => {
                        changing()
                        code.uncode(
                          toUncode.map((line) => ({ id: line.id, version: line.version })),
                          () => {
                            setIds(new Set())
                          },
                        )
                      }}
                    >
                      {uncodeWords(toUncode.length)}
                    </Button>
                  ) : null}
                </ListBar>
                <ul
                  data-slot="card-lines"
                  aria-busy={list.isPlaceholderData || undefined}
                  className={cn(
                    '@container/lines divide-y overflow-hidden rounded-lg border bg-card transition-opacity duration-150',
                    list.isPlaceholderData && 'opacity-60',
                  )}
                >
                  {items.map((line) => (
                    <LineRow
                      key={line.id}
                      line={line}
                      search={`?${writeCard(params, { line: line.id, load: null }).toString()}`}
                      open={line.id === address.line}
                      ticks={pickable.length > 0}
                      acts={acts}
                      tick={
                        canCode && canBatch(line) ? (
                          <Checkbox
                            checked={pickedIds.has(line.id)}
                            aria-label={pickOne(line.description, formatShortDate(line.spent_on))}
                            className="mt-0.5"
                            onCheckedChange={(checked) => {
                              const next = new Set(pickedIds)
                              if (checked === true) next.add(line.id)
                              else next.delete(line.id)
                              setIds(next)
                            }}
                          />
                        ) : pickable.length > 0 ? (
                          // Keeps the descriptions in one line under each other.
                          <span aria-hidden="true" className="block size-4" />
                        ) : undefined
                      }
                    />
                  ))}
                </ul>
                {page.total > CARD_PAGE ? (
                  <Pager
                    page={{ pageIndex: address.page - 1, pageSize: CARD_PAGE, total: page.total }}
                    onPageChange={(index) => {
                      change({ page: index + 1 })
                    }}
                  />
                ) : null}
              </>
            ) : (
              <EmptyState
                title={NO_MATCH}
                description={NO_MATCH_NEXT}
                action={
                  isFiltered(address) || address.page > 1 ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        change(NO_FILTERS)
                      }}
                    >
                      {SHOW_ALL}
                    </Button>
                  ) : undefined
                }
              />
            )}
          </section>
        </>
      ) : (
        <EmptyState
          icon={CreditCard}
          title={noStatementFor(formatMonthYear(`${month}-01`))}
          description={canCode ? NO_STATEMENT_NEXT : NO_STATEMENT_VIEWER}
          action={canCode ? <LoadButton sheet="statement" main onOpen={openLoad} /> : undefined}
        />
      )}

      <LinePanel
        lineId={address.line}
        known={known}
        form={form.data}
        code={code}
        picking={pickingFor !== null && pickingFor === address.line}
        onPicking={(open) => {
          setPickingFor(open ? address.line : null)
        }}
        onClose={() => {
          setPickingFor(null)
          change({ line: null }, true)
        }}
        returnFocus={() => rowLink(lastLine) ?? lines.current}
      />
      {sheets}
    </div>
  )
}

/** Over the list: its totals, "pick all" and the batch buttons. */
function ListBar({
  page,
  pickable,
  picked,
  note,
  onPickAll,
  children,
}: {
  page: CardLines
  pickable: number
  picked: number
  /** Under the buttons: why "Confirm" takes fewer lines than have a sure code. */
  note: string | null
  onPickAll: (all: boolean) => void
  children: ReactNode
}) {
  const noteId = useId()
  const all = pickable > 0 && picked === pickable
  return (
    <div className="flex flex-col gap-1.5">
      <div
        data-slot="lines-bar"
        aria-describedby={note ? noteId : undefined}
        className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2 touch:min-h-11"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pl-4">
          {pickable > 0 ? (
            <Checkbox
              checked={all ? true : picked > 0 ? 'indeterminate' : false}
              aria-label={PICK_ALL}
              onCheckedChange={(checked) => {
                onPickAll(checked === true)
              }}
            />
          ) : null}
          <p data-slot="lines-totals" className="text-ui text-muted-foreground" aria-live="polite">
            {picked > 0 ? `${pickedWords(picked)} · ` : ''}
            {matchWords(page.total)}
            {' · '}
            <Money
              value={page.amount_total}
              currency="AUD"
              className="font-semibold text-foreground"
            />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
      {note ? (
        <p id={noteId} className="text-caption text-muted-foreground sm:text-right">
          {note}
        </p>
      ) : null}
    </div>
  )
}

/** The lines the last batch left as they were, each with why. */
function SkippedBox({ skipped, onHide }: { skipped: readonly SkippedLine[]; onHide: () => void }) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="lines-skipped"
      className="flex flex-col gap-2 rounded-lg border border-review bg-review-soft p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={titleId} role="status" className="text-ui font-semibold text-review-ink">
          {skippedTitle(skipped.length)}
        </h2>
        <Button type="button" variant="ghost" size="sm" className="touch:h-11" onClick={onHide}>
          {SKIPPED_CLOSE}
        </Button>
      </div>
      <ul className="flex flex-col gap-1">
        {skipped.map((one) => (
          <li key={one.id} className="text-ui break-words text-foreground">
            <span className="font-semibold">{one.label ?? A_LINE}:</span> {skipWords(one)}
          </li>
        ))}
      </ul>
    </section>
  )
}
