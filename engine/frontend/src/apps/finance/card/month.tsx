/**
 * The month's box on the Card coding page (PLAN-V35 T3-4, choices 23 to 25): which month, where
 * it stands, its statements and its export.
 *
 * - **The month** is picked from the months that have a statement. A month a link asks for that
 *   has none yet is in the pick too, so the page can say so and offer the load.
 * - **Where it stands:** lines to code, ready to export, exported and missing receipts. Each
 *   number opens those lines in the list below (the same filters Reporting's links use). Then the
 *   due day: "Due on the 5th working day" of the next month, with "Overdue" in words once it has
 *   passed with lines left, and "Closed" once every line is exported.
 * - **Each statement** (a month can hold more than one loaded file): its name, its lines, who
 *   loaded it, and its suggestions. While AI suggests codes the site's usual piece shows it
 *   (`AiWorking`), and the lines are read again when it ends. A failure says why in the server's
 *   plain words, with "Suggest codes" to ask again; the lines can always be coded by hand.
 *   "Delete" asks first, and shows only while none of its lines is exported.
 * - **The export:** "Export for Xero" and "Export for MYOB", the layout set in Admin first. It is
 *   the Navy button once nothing is left to code. The file downloads, the lines lock, and the
 *   notice has Undo. Each export made is listed with "Download again" and "Undo export", which
 *   asks first, since the file may already be in the accounts.
 * - **A double press sends once** (the suggestions, the export, the undo, the delete).
 * - **A Viewer** reads all of it and has "Download again" only.
 */
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, CalendarClock, Download, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import {
  cardChanged,
  cardKeys,
  fetchExportFile,
  monthText,
  useCardExports,
  useCardStatements,
  useDeleteStatement,
  useMakeExport,
  useSuggestCodes,
  useUndoExport,
  type CardExport,
  type CardForm,
  type CardLayout,
  type CardMonth,
  type CardStatement,
} from '@/api/hooks/finance-card'
import { AiWorking, aiTask } from '@/components/ai-working'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { Pending } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { saveFile } from '@/lib/download'
import { formatDate, formatMonthYear, formatShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CardAddress } from './address'
import { cardProblemWords } from './problems'
import {
  CLOSED,
  CLOSED_NOTE,
  DELETE_FAILED,
  DELETE_STATEMENT,
  DELETE_TITLE,
  DELETE_YES,
  deleteBody,
  deleteNamed,
  DOWNLOAD_AGAIN,
  DOWNLOAD_BUSY,
  dueRule,
  dueWords,
  EXPORT_BUSY,
  EXPORT_FAILED,
  EXPORT_NOTE,
  EXPORT_SAVED_NOT_DOWNLOADED,
  EXPORTED,
  exportedToast,
  exportFor,
  exportLine,
  EXPORTS,
  exportUndone,
  KEEP,
  leftBehind,
  loadedBy,
  MISSING_RECEIPTS,
  missingStillExport,
  MONTH_BOX,
  MONTH_FAILED,
  MONTH_LABEL,
  MONTH_TOTAL,
  NOTHING_CODED,
  OVERDUE,
  READY_TO_EXPORT,
  SHOW_ITS_LINES,
  showThem,
  STATEMENT_DELETED,
  STATEMENTS,
  SUGGEST,
  SUGGEST_BUSY,
  SUGGEST_DONE,
  SUGGEST_HINT_AI,
  SUGGEST_HINT_RULE,
  SUGGEST_STARTED,
  suggestNamed,
  TO_CODE,
  UNDO,
  UNDO_EXPORT,
  UNDO_EXPORT_FAILED,
  UNDO_EXPORT_TITLE,
  UNDO_EXPORT_YES,
  undoExportBody,
} from './words'

const WEEKDAY = new Intl.DateTimeFormat('en-AU', { weekday: 'short', timeZone: 'UTC' })
const MONTH_NAME = new Intl.DateTimeFormat('en-AU', { month: 'long', timeZone: 'UTC' })

/** A day as its own date, whatever the reader's time zone: "2026-12-07" is the 7th everywhere. */
function utcDay(day: string): Date {
  return new Date(`${day.slice(0, 10)}T00:00:00Z`)
}

/** "Mon 7 Dec". */
function weekDayWords(day: string): string {
  return `${WEEKDAY.format(utcDay(day))} ${formatShortDate(day)}`
}

export interface MonthBoxProps {
  /** The month on screen, YYYY-MM. */
  month: string
  /** The months that have a statement, the newest first. */
  months: readonly CardMonth[]
  form: CardForm
  /** The month's statement filter, from the address. */
  statement: string | null
  onMonth: (month: string) => void
  /** The page's address with these filters, for a number's link. */
  hrefFor: (filters: Partial<CardAddress>) => string
}

/** One number of the month, as a link to its lines when there are some. */
function Stat({
  name,
  count,
  to,
  warn = false,
}: {
  name: string
  count: number
  to: string
  warn?: boolean
}) {
  const number = count.toLocaleString('en-AU')
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption text-muted-foreground">{name}</dt>
      <dd className="text-section font-semibold text-foreground tabular-nums">
        {count > 0 ? (
          <Link
            to={to}
            preventScrollReset
            aria-label={showThem(name, count)}
            className={cn(
              'inline-flex min-h-6 items-center rounded-sm text-link underline underline-offset-4 touch:min-h-11',
              warn && 'text-review-ink',
            )}
          >
            {number}
          </Link>
        ) : (
          number
        )}
      </dd>
    </div>
  )
}

export function MonthBox({ month, months, form, statement, onMonth, hrefFor }: MonthBoxProps) {
  const pickId = useId()
  const info = months.find((one) => monthText(one.month) === month)
  const options = months.map((one) => ({ value: monthText(one.month), label: one.month_label }))
  if (!info) options.unshift({ value: month, label: formatMonthYear(`${month}-01`) })

  return (
    <section
      aria-label={MONTH_BOX}
      data-slot="card-month"
      className="flex flex-col gap-5 rounded-lg border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex w-full flex-col gap-1.5 sm:w-56">
          <label htmlFor={pickId} className="text-caption font-semibold text-muted-foreground">
            {MONTH_LABEL}
          </label>
          <Select value={month} onValueChange={onMonth}>
            <SelectTrigger id={pickId} data-slot="month-pick" className="w-full touch:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {info ? <Due info={info} workingDay={form.export_working_day} /> : null}
      </div>

      {info ? (
        <>
          <dl
            data-slot="month-counts"
            className="grid grid-cols-2 gap-x-6 gap-y-3 border-t pt-4 sm:grid-cols-5"
          >
            <Stat name={TO_CODE} count={info.counts.to_code} to={hrefFor({ statuses: ['to_code'] })} />
            <Stat
              name={READY_TO_EXPORT}
              count={info.counts.coded}
              to={hrefFor({ statuses: ['coded'] })}
            />
            <Stat
              name={EXPORTED}
              count={info.counts.exported}
              to={hrefFor({ statuses: ['exported'] })}
            />
            <Stat
              name={MISSING_RECEIPTS}
              count={info.missing_receipts}
              to={hrefFor({ receipt: 'missing' })}
              warn
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-caption text-muted-foreground">{MONTH_TOTAL}</dt>
              <dd className="text-section font-semibold text-foreground">
                <Money value={info.total} currency="AUD" />
              </dd>
            </div>
          </dl>
          <Statements
            month={month}
            form={form}
            picked={statement}
            pickId={pickId}
            hrefFor={hrefFor}
          />
          <Exports month={month} info={info} form={form} />
        </>
      ) : null}
    </section>
  )
}

/** When the month is due, and whether it is late or closed, in words with an icon. */
function Due({ info, workingDay }: { info: CardMonth; workingDay: number }) {
  return (
    <div data-slot="month-due" className="flex min-w-0 flex-col gap-1 sm:items-end">
      <p className="flex flex-wrap items-center gap-2 text-ui font-semibold text-foreground">
        {info.done ? (
          <Badge variant="pass">
            <BadgeCheck aria-hidden="true" />
            {CLOSED}
          </Badge>
        ) : info.overdue ? (
          <Badge variant="review">
            <TriangleAlert aria-hidden="true" />
            {OVERDUE}
          </Badge>
        ) : (
          <CalendarClock aria-hidden="true" className="size-4 text-muted-foreground" />
        )}
        {info.done ? CLOSED_NOTE : dueWords(weekDayWords(info.due_on))}
      </p>
      <p className="text-caption text-muted-foreground">
        {dueRule(workingDay, MONTH_NAME.format(utcDay(info.due_on)))}
      </p>
    </div>
  )
}

/** The month's loaded files, each with its suggestions. */
function Statements({
  month,
  form,
  picked,
  pickId,
  hrefFor,
}: {
  month: string
  form: CardForm
  picked: string | null
  pickId: string
  hrefFor: (filters: Partial<CardAddress>) => string
}) {
  const client = useQueryClient()
  const titleId = useId()
  const hintId = useId()
  const statements = useCardStatements(month)
  const items = statements.data?.items ?? []
  const running = items.some((one) => one.suggest.status === 'running')
  // The suggestions ended: the lines are read again, so they show what came.
  const was = useRef(false)
  useEffect(() => {
    if (was.current && !running) {
      cardChanged(client)
      toast(SUGGEST_DONE)
    }
    was.current = running
  }, [running, client])
  // While they run, each look at the statement reads the lines again too: they fill in as they come.
  const lookedAt = statements.dataUpdatedAt
  useEffect(() => {
    if (running) void client.invalidateQueries({ queryKey: cardKeys.lines() })
  }, [running, lookedAt, client])

  return (
    <section aria-labelledby={titleId} data-slot="card-statements" className="flex flex-col gap-3">
      <h2 id={titleId} className="text-ui font-semibold text-foreground">
        {STATEMENTS}
      </h2>
      {statements.isPending ? (
        <Pending label={STATEMENTS}>
          {/* The size of one statement and the line under it, so the filters below don't move. */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-lg border p-3">
              <div className="flex min-w-0 flex-col gap-1.5 py-0.5">
                <Skeleton className="h-4 w-56 max-w-full" />
                <Skeleton className="h-3.5 w-44 max-w-full" />
              </div>
              {form.can_code ? <Skeleton className="h-8 w-28 touch:h-11" /> : null}
            </div>
            {form.can_code ? <Skeleton className="my-0.5 h-3.5 w-3/5" /> : null}
          </div>
        </Pending>
      ) : statements.isError ? (
        <ErrorState
          error={statements.error}
          context={MONTH_FAILED}
          onRetry={() => {
            void statements.refetch()
          }}
        />
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {items.map((one) => (
              <StatementRow
                key={one.id}
                statement={one}
                canCode={form.can_code}
                hintId={hintId}
                several={items.length > 1}
                picked={picked === one.id}
                showHref={hrefFor({ statement: one.id })}
                focusAfterDelete={pickId}
              />
            ))}
          </ul>
          {form.can_code && items.some((one) => one.counts.to_code > 0) ? (
            <p id={hintId} className="text-caption text-muted-foreground">
              {form.ai_on ? SUGGEST_HINT_AI : (form.ai_note?.trim() || SUGGEST_HINT_RULE)}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}

function StatementRow({
  statement,
  canCode,
  hintId,
  several,
  picked,
  showHref,
  focusAfterDelete,
}: {
  statement: CardStatement
  canCode: boolean
  hintId: string
  several: boolean
  picked: boolean
  showHref: string
  /** The control that takes the focus once the statement, and its Delete button, are gone. */
  focusAfterDelete: string
}) {
  const suggest = useSuggestCodes()
  const remove = useDeleteStatement()
  const [asking, setAsking] = useState(false)
  // A second press lands before the button is drawn as off: this stops it at once.
  const starting = useRef(false)
  const saidYes = useRef(false)
  const state = statement.suggest.status
  const note = statement.suggest.note?.trim() ?? ''

  const start = (): void => {
    if (starting.current) return
    starting.current = true
    suggest.mutate(
      { id: statement.id },
      {
        onSuccess: (now) => {
          // With AI off, code's own rule has run by the time the answer is in.
          if (now.suggest.status === 'running') toast(SUGGEST_STARTED)
        },
        onError: (error) => {
          toast.error(SUGGEST, { description: cardProblemWords(error) })
        },
        onSettled: () => {
          starting.current = false
        },
      },
    )
  }

  const suggestButton =
    canCode && statement.counts.to_code > 0 && state !== 'running' ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="touch:h-11"
        disabled={suggest.isPending}
        aria-busy={suggest.isPending || undefined}
        aria-label={suggestNamed(statement.label)}
        aria-describedby={hintId}
        onClick={start}
      >
        {suggest.isPending ? SUGGEST_BUSY : SUGGEST}
      </Button>
    ) : null

  return (
    <li
      data-slot="card-statement"
      data-statement={statement.id}
      className="flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-ui font-semibold break-words text-foreground">{statement.label}</p>
          <p className="text-caption break-words text-muted-foreground">
            {loadedBy(
              statement.line_count,
              formatDate(statement.loaded_at),
              statement.loaded_by?.name ?? null,
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {several && !picked ? (
            <Button asChild variant="ghost" size="sm" className="touch:h-11">
              <Link to={showHref} preventScrollReset>
                {SHOW_ITS_LINES}
              </Link>
            </Button>
          ) : null}
          {state === 'failed' ? null : suggestButton}
          {statement.can_delete ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="touch:h-11"
              disabled={remove.isPending}
              aria-label={deleteNamed(statement.label)}
              onClick={() => {
                setAsking(true)
              }}
            >
              {DELETE_STATEMENT}
            </Button>
          ) : null}
        </div>
      </div>
      {state === 'running' ? (
        <AiWorking {...aiTask('card_coding', statement.label)} state="working" canLeave />
      ) : state === 'failed' ? (
        <AiWorking
          {...aiTask('card_coding', statement.label)}
          state="failed"
          reason={note || null}
          retry={suggestButton}
        />
      ) : note ? (
        <p data-slot="suggest-note" className="text-caption text-muted-foreground">
          {note}
        </p>
      ) : null}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            // After a yes the row goes, and "Delete" with it: the month's pick takes the focus.
            if (!saidYes.current) return
            saidYes.current = false
            event.preventDefault()
            document.getElementById(focusAfterDelete)?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{DELETE_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteBody(statement.label, statement.line_count)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{KEEP}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (remove.isPending) return
                saidYes.current = true
                remove.mutate(
                  { id: statement.id },
                  {
                    onSuccess: () => {
                      toast(STATEMENT_DELETED)
                    },
                    onError: (error) => {
                      toast.error(DELETE_FAILED, { description: cardProblemWords(error) })
                    },
                  },
                )
              }}
            >
              {DELETE_YES}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}

/** The month's export: the two layouts, and the exports made. */
function Exports({ month, info, form }: { month: string; info: CardMonth; form: CardForm }) {
  const titleId = useId()
  const noteId = useId()
  const make = useMakeExport()
  const undo = useUndoExport()
  const exports = useCardExports(month)
  const [asking, setAsking] = useState<CardExport | null>(null)
  // A second press lands before the buttons are drawn as off: this stops it at once.
  const running = useRef(false)
  // The month's counts are being read again after a change: a press meanwhile would act on the
  // old ones (a second export of lines just exported), so it waits for the new ones.
  const rereading = useIsFetching({ queryKey: cardKeys.months() }) > 0
  const made = exports.data?.items ?? []
  const canExport = form.can_code && info.counts.coded > 0
  // An undone export's row goes, and "Undo export" with it: once the question is answered with
  // a yes, this box takes the focus, so the keyboard carries on from the exports and not from
  // the top of the page.
  const box = useRef<HTMLElement>(null)
  const saidYes = useRef(false)
  const layouts: readonly CardLayout[] =
    form.export_layout === 'myob' ? ['myob', 'xero'] : ['xero', 'myob']

  const undoNow = (id: string): void => {
    if (running.current) return
    running.current = true
    undo.mutate(
      { id },
      {
        onSuccess: (done) => {
          toast(exportUndone(done.lines))
        },
        onError: (error) => {
          toast.error(UNDO_EXPORT_FAILED, { description: cardProblemWords(error) })
        },
        onSettled: () => {
          running.current = false
        },
      },
    )
  }

  const exportNow = (layout: CardLayout): void => {
    if (running.current || rereading) return
    running.current = true
    make.mutate(
      { month, layout },
      {
        onSuccess: (done) => {
          toast(exportedToast(done.line_count, done.layout), {
            action: {
              label: UNDO,
              onClick: () => {
                undoNow(done.id)
              },
            },
          })
          fetchExportFile(done)
            .then((file) => {
              saveFile(file.blob, file.filename)
            })
            .catch(() => {
              toast.error(EXPORT_SAVED_NOT_DOWNLOADED)
            })
        },
        onError: (error) => {
          toast.error(EXPORT_FAILED, { description: cardProblemWords(error) })
        },
        onSettled: () => {
          running.current = false
        },
      },
    )
  }

  // An undone export leaves nothing here for a moment: its row is gone, and the month's counts
  // (which bring the export buttons back) are still being read. Once an export was undone on
  // this visit the box stays, so the focus it was given isn't lost.
  const stays = undo.isPending || undo.isSuccess
  // The month has exported lines, so it has an export: a still row keeps its room while the
  // list is read, and the filters below don't move when it comes.
  const coming = exports.isPending && info.counts.exported > 0
  if (!canExport && made.length === 0 && !stays && !coming) return null
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-slot="card-exports"
      className="flex flex-col gap-3 border-t pt-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
    >
      <h2 id={titleId} className="text-ui font-semibold text-foreground">
        {EXPORTS}
      </h2>
      {canExport ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            {layouts.map((layout, index) => (
              <Button
                key={layout}
                type="button"
                // The Navy button once nothing is left to code: the month closes with it.
                variant={index === 0 && info.counts.to_code === 0 ? 'default' : 'outline'}
                className="touch:h-11"
                disabled={make.isPending || undo.isPending}
                aria-busy={make.isPending || undefined}
                aria-describedby={noteId}
                onClick={() => {
                  exportNow(layout)
                }}
              >
                <Download aria-hidden="true" />
                {make.isPending && make.variables.layout === layout ? EXPORT_BUSY : exportFor(layout)}
              </Button>
            ))}
          </div>
          <p id={noteId} className="text-caption text-muted-foreground">
            {[
              info.counts.to_code > 0 ? leftBehind(info.counts.to_code) : null,
              info.missing_receipts > 0 ? missingStillExport(info.missing_receipts) : null,
              EXPORT_NOTE,
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        </div>
      ) : null}
      {coming ? (
        <Pending label={EXPORTS}>
          <Skeleton className="h-12.5 w-full rounded-lg" />
        </Pending>
      ) : !canExport && made.length === 0 ? (
        <p className="text-ui text-muted-foreground">{NOTHING_CODED}</p>
      ) : null}
      {made.length > 0 ? (
        <ul data-slot="exports-made" className="divide-y rounded-lg border">
          {made.map((one) => (
            <ExportRow
              key={one.id}
              made={one}
              canUndo={form.can_code}
              busy={undo.isPending || make.isPending}
              onUndo={() => {
                setAsking(one)
              }}
            />
          ))}
        </ul>
      ) : null}
      <AlertDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null)
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            if (!saidYes.current) return
            saidYes.current = false
            event.preventDefault()
            box.current?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{UNDO_EXPORT_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>
              {asking ? undoExportBody(asking.line_count, asking.layout) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{KEEP}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!asking) return
                saidYes.current = true
                undoNow(asking.id)
              }}
            >
              {UNDO_EXPORT_YES}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function ExportRow({
  made,
  canUndo,
  busy,
  onUndo,
}: {
  made: CardExport
  canUndo: boolean
  busy: boolean
  onUndo: () => void
}) {
  const [getting, setGetting] = useState(false)
  const running = useRef(false)
  return (
    <li
      data-slot="card-export"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2"
    >
      <p className="min-w-0 text-ui break-words text-foreground">
        {exportLine(
          made.layout,
          made.line_count,
          formatDate(made.made_at),
          made.made_by?.name ?? null,
        )}
        {' · '}
        <Money value={made.total} currency="AUD" className="font-semibold" />
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          disabled={getting}
          aria-busy={getting || undefined}
          onClick={() => {
            if (running.current) return
            running.current = true
            setGetting(true)
            fetchExportFile(made)
              .then((file) => {
                saveFile(file.blob, file.filename)
              })
              .catch((error: unknown) => {
                toast.error(EXPORT_FAILED, { description: cardProblemWords(error) })
              })
              .finally(() => {
                running.current = false
                setGetting(false)
              })
          }}
        >
          <Download aria-hidden="true" />
          {getting ? DOWNLOAD_BUSY : DOWNLOAD_AGAIN}
        </Button>
        {canUndo ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="touch:h-11"
            disabled={busy}
            onClick={onUndo}
          >
            {UNDO_EXPORT}
          </Button>
        ) : null}
      </div>
    </li>
  )
}
