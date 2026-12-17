/**
 * "Load the card statement" (PLAN-V35 T3-4, choices 20 and 21): the bank's CSV file, in a sheet
 * from the bottom on a phone and a side panel on a laptop. Nothing is saved until the person has
 * seen what the file would do.
 *
 * 1. **Pick the file.** One that isn't a CSV, is empty or is over the server's limit (5 MB) is
 *    refused here in plain words, before anything is sent. The server's own refusal (413, 422)
 *    shows under the same box.
 * 2. **The preview.** How many lines would load, how many are loaded already and how many rows
 *    can't be read, each of those with its row and why. Then "Which column is the date?", the
 *    description, the amount and the card holder: the ones picked last time for this bank's file
 *    (the page says so), else a guess; how the file writes a spend; the statement's month; and a
 *    name. The first lines show as they would load. A card number shows its last 4 digits only.
 * 3. **A change needs "Check again"** before the load, so what loads is always what was shown.
 *    **The month can't be after this month** (in Melbourne): the picker stops there, a typed one
 *    says so at once and is never sent, and the server's own refusal (422 `month_not_started`)
 *    shows under the month.
 * 4. **Load.** The sheet's one Navy button says how many: "Load 42 lines". A double press loads
 *    once, and the same file twice loads nothing twice (the server knows each line).
 */
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  monthText,
  useLoadStatement,
  usePreviewStatement,
  type CardColumns,
  type CardSpendSign,
  type CardStatement,
  type CardStatementPreview,
} from '@/api/hooks/finance-card'
import { Money } from '@/components/money'
import { Segmented } from '@/components/motion'
import { useClosePanel } from '@/components/panel-frame'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatMonthYear, formatShortDate, melbourneDate } from '@/lib/format'
import { CsvField, ProblemRows } from './csv-field'
import { csvProblem } from './files'
import { cardProblemWords, isCode } from './problems'
import {
  ALREADY_THERE,
  andMore,
  CANCEL,
  CHANGED_SINCE,
  CHECK_AGAIN,
  CHOOSE_ANOTHER,
  COLUMN_NEEDED,
  COLUMN_QUESTIONS,
  COLUMN_TWICE,
  COLUMNS_GUESSED,
  COLUMNS_NEEDED,
  COLUMNS_REMEMBERED,
  FIRST_ROWS,
  loadedToast,
  loadLines,
  monthNotStarted,
  NO_COLUMN,
  NO_HEADER,
  NOTHING_READABLE,
  NOTHING_TO_LOAD,
  PICK_COLUMN,
  previewWords,
  RAW_ROWS,
  READING_FILE,
  ROWS_NOT_READ,
  rowWords,
  SPENDS_LABEL,
  SPENDS_WORDS,
  STATEMENT_FILE_HELP,
  STATEMENT_MONTH,
  STATEMENT_MONTH_BAD,
  STATEMENT_MONTH_HINT,
  STATEMENT_NAME,
  STATEMENT_NAME_HINT,
  WHICH_COLUMNS,
  WILL_LOAD,
} from './words'

const NONE = '__none__'
/** The fields a statement's columns are picked for. Every one but the card holder is needed. */
const FIELDS = ['date', 'description', 'amount', 'card_holder'] as const
type FieldName = (typeof FIELDS)[number]
const MONTH = /^20\d\d-(?:0[1-9]|1[0-2])$/
/** The most letters a statement's name takes (the server's limit). */
const LABEL_MAX = 120

const SPENDS: readonly { value: CardSpendSign; label: string }[] = [
  { value: 'positive', label: SPENDS_WORDS.positive },
  { value: 'negative', label: SPENDS_WORDS.negative },
]

/** The picked columns, without the ones left at "Not in this file". */
function tidy(columns: CardColumns): CardColumns {
  return Object.fromEntries(
    FIELDS.flatMap((field) => {
      const header = columns[field]
      return header ? [[field, header]] : []
    }),
  )
}

function sameColumns(one: CardColumns, two: CardColumns): boolean {
  return FIELDS.every((field) => (one[field] ?? '') === (two[field] ?? ''))
}

/** What is wrong with a field's pick, or null. */
function columnError(columns: CardColumns, field: FieldName): string | null {
  const picked = columns[field]
  if (!picked) return field === 'card_holder' ? null : COLUMN_NEEDED[field]
  const before = FIELDS.slice(0, FIELDS.indexOf(field))
  return before.some((other) => columns[other] === picked) ? COLUMN_TWICE : null
}

function ColumnPick({
  field,
  columns,
  header,
  showError,
  onChange,
}: {
  field: FieldName
  columns: CardColumns
  header: readonly string[]
  showError: boolean
  onChange: (header: string | null) => void
}) {
  const id = useId()
  const optional = field === 'card_holder'
  const error = showError ? columnError(columns, field) : null
  return (
    <Field data-invalid={error ? true : undefined} className="gap-1.5">
      <FieldLabel htmlFor={id}>{COLUMN_QUESTIONS[field]}</FieldLabel>
      <Select
        value={columns[field] ?? (optional ? NONE : '')}
        onValueChange={(next) => {
          onChange(next === NONE ? null : next)
        }}
      >
        <SelectTrigger
          id={id}
          className="w-full touch:h-11"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        >
          <SelectValue placeholder={PICK_COLUMN} />
        </SelectTrigger>
        <SelectContent>
          {optional ? <SelectItem value={NONE}>{NO_COLUMN}</SelectItem> : null}
          {header.map((name) => (
            <SelectItem key={name} value={name}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  )
}

/** The first lines as they would load: a short list that fits a phone, with nothing cut. */
function SampleLines({ preview }: { preview: CardStatementPreview }) {
  if (preview.sample.length === 0) return null
  return (
    <section aria-label={FIRST_ROWS} className="flex flex-col gap-2">
      <h3 className="text-ui font-semibold">{FIRST_ROWS}</h3>
      <ul data-slot="statement-sample" className="divide-y rounded-lg border">
        {preview.sample.map((line) => (
          <li key={line.row} className="flex items-start gap-3 px-3 py-2">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-ui break-words text-foreground">{line.description}</span>
              <span className="text-caption break-words text-muted-foreground">
                {[rowWords(line.row), formatShortDate(line.spent_on), line.card_holder]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5">
              <Money value={line.amount} currency="AUD" className="text-ui font-semibold" />
              <span className="text-caption text-muted-foreground">
                {line.already_loaded ? ALREADY_THERE : WILL_LOAD}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The file's own first rows, to help pick the columns. It scrolls inside its own box. */
function RawRows({ preview }: { preview: CardStatementPreview }) {
  if (preview.sample_raw.length === 0) return null
  return (
    <section aria-label={RAW_ROWS} className="flex flex-col gap-2">
      <h3 className="text-ui font-semibold">{RAW_ROWS}</h3>
      <div
        className="overflow-x-auto rounded-lg border"
        // A keyboard reaches the box to scroll it.
        tabIndex={0}
        role="group"
        aria-label={RAW_ROWS}
      >
        <table className="w-full text-left text-caption">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              {preview.header.map((name) => (
                <th key={name} scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {preview.sample_raw.map((cells, index) => (
              <tr key={index}>
                {preview.header.map((name, column) => (
                  <td key={name} className="px-3 py-2 whitespace-nowrap">
                    {cells[column] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export interface LoadStatementProps {
  /** The biggest file the server takes, in bytes. 0 while it isn't known: only the server checks. */
  maxBytes: number
  /** The month to load for, YYYY-MM, when the page is on a month with no statement yet. */
  month: string | null
  /** The statement was loaded: the page opens its month. Then the sheet closes. */
  onLoaded: (statement: CardStatement) => void
}

/** The sheet's inside. Drawn only while the sheet is open, so each opening starts with no file. */
export function LoadStatement({ maxBytes, month: startMonth, onLoaded }: LoadStatementProps) {
  const close = useClosePanel()
  const input = useRef<HTMLInputElement>(null)
  const monthId = useId()
  const nameId = useId()
  const spendsId = useId()
  const preview = usePreviewStatement()
  const load = useLoadStatement()
  // A second press lands before the button is drawn as off: this stops it at once.
  const loading = useRef(false)
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  /** What the pickers show. */
  const [columns, setColumns] = useState<CardColumns>({})
  const [spendsAre, setSpendsAre] = useState<CardSpendSign>('positive')
  // This month in Melbourne, YYYY-MM: a statement's month can't be after it.
  const thisMonth = melbourneDate().slice(0, 7)
  // A month from the address that hasn't started isn't offered: the file's own month is.
  const startOn = startMonth !== null && startMonth <= thisMonth ? startMonth : null
  const [month, setMonth] = useState(startOn ?? '')
  const [label, setLabel] = useState('')
  const [tried, setTried] = useState(false)

  const shown = preview.data
  const usedMonth = shown?.month ? monthText(shown.month) : ''
  const changed = shown
    ? !sameColumns(columns, shown.columns) ||
      spendsAre !== shown.spends_are ||
      (month !== usedMonth && month !== '')
    : false
  const columnsWrong = FIELDS.some((field) => columnError(columns, field) !== null)
  const monthLate = MONTH.test(month) && month > thisMonth
  const monthWrong = month !== '' && (!MONTH.test(month) || monthLate)
  const failed = preview.error ?? load.error
  // The server refused the month (its clock, not this computer's, says which month it is): its
  // words go under the month while the month's box is on screen, until the month is changed.
  const [refusedMonth, setRefusedMonth] = useState<string | null>(null)
  const monthRefused =
    failed !== null && isCode(failed, 'month_not_started') && refusedMonth === month && !!shown
  const monthError = monthLate
    ? monthNotStarted(formatMonthYear(`${thisMonth}-01`))
    : monthRefused
      ? cardProblemWords(failed)
      : tried && monthWrong
        ? STATEMENT_MONTH_BAD
        : null
  const busy = preview.isPending || load.isPending

  const check = (picked: File, own: boolean): void => {
    load.reset()
    preview.mutate(
      own
        ? {
            file: picked,
            columns: tidy(columns),
            spendsAre,
            month: MONTH.test(month) ? month : null,
          }
        : { file: picked, columns: null, spendsAre: null, month: startOn },
      {
        onSuccess: (data) => {
          setColumns(data.columns)
          setSpendsAre(data.spends_are)
          setMonth(data.month ? monthText(data.month) : (startOn ?? ''))
          setTried(false)
        },
        onError: () => {
          setRefusedMonth(month)
        },
      },
    )
  }

  const pick = (picked: File | undefined): void => {
    if (!picked) return
    const problem = csvProblem(picked, maxBytes, 'statement')
    setFileError(problem)
    preview.reset()
    load.reset()
    setColumns({})
    setTried(false)
    setFile(problem ? null : picked)
    if (!problem) check(picked, false)
  }

  const another = (): void => {
    preview.reset()
    load.reset()
    setFile(null)
    setFileError(null)
    setColumns({})
    setTried(false)
    if (input.current) {
      input.current.value = ''
      input.current.focus()
    }
  }

  const checkAgain = (): void => {
    if (!file || busy) return
    setTried(true)
    if (columnsWrong || monthWrong) return
    check(file, true)
  }

  const loadNow = (): void => {
    if (!file || !shown || changed || busy || loading.current || shown.ready === 0) return
    if (monthWrong) {
      setTried(true)
      return
    }
    loading.current = true
    load.mutate(
      {
        file,
        columns: tidy(columns),
        spendsAre,
        month: MONTH.test(month) ? month : null,
        label,
      },
      {
        onSuccess: (done) => {
          toast(loadedToast(done))
          onLoaded(done.statement)
          close()
        },
        onError: () => {
          setRefusedMonth(month)
        },
        onSettled: () => {
          loading.current = false
        },
      },
    )
  }

  const more = shown ? shown.problems_total - shown.problems.length : 0
  // Where the picked columns came from: said only for the server's own pick (the file went
  // with none), and only when it picked any.
  const offered =
    shown !== undefined &&
    preview.variables?.columns === null &&
    Object.keys(shown.columns).length > 0
  const source = shown
    ? [
        shown.remembered ? COLUMNS_REMEMBERED : offered ? COLUMNS_GUESSED : null,
        shown.has_header ? null : NO_HEADER,
      ]
        .filter(Boolean)
        .join(' ')
    : ''
  return (
    <div className="flex flex-col gap-5" data-slot="load-statement">
      <CsvField
        ref={input}
        error={fileError ?? (failed && !monthRefused ? cardProblemWords(failed) : null)}
        help={STATEMENT_FILE_HELP}
        disabled={busy}
        onPick={pick}
      />
      {preview.isPending ? (
        <Pending label={READING_FILE}>
          <SkeletonLines count={6} />
        </Pending>
      ) : shown ? (
        <>
          <p data-slot="statement-summary" role="status" className="text-ui text-foreground">
            {shown.needs_columns ? COLUMNS_NEEDED : previewWords(shown)}
          </p>
          <section aria-label={WHICH_COLUMNS} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h3 className="text-ui font-semibold">{WHICH_COLUMNS}</h3>
              {source ? (
                <p data-slot="columns-source" className="text-caption text-muted-foreground">
                  {source}
                </p>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
              {FIELDS.map((field) => (
                <ColumnPick
                  key={field}
                  field={field}
                  columns={columns}
                  header={shown.header}
                  showError={tried || columns[field] !== undefined}
                  onChange={(header) => {
                    setColumns((before) => {
                      const next = { ...before }
                      if (header === null) delete next[field]
                      else next[field] = header
                      return next
                    })
                  }}
                />
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <span id={spendsId} className="text-ui font-semibold text-foreground">
                {SPENDS_LABEL}
              </span>
              <Segmented<CardSpendSign>
                aria-labelledby={spendsId}
                options={SPENDS}
                value={spendsAre}
                onChange={setSpendsAre}
              />
            </div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
              <Field data-invalid={monthError ? true : undefined} className="gap-1.5">
                <FieldLabel htmlFor={monthId}>{STATEMENT_MONTH}</FieldLabel>
                <Input
                  id={monthId}
                  type="month"
                  value={month}
                  // The picker offers no month after this one.
                  max={thisMonth}
                  aria-invalid={monthError ? true : undefined}
                  aria-describedby={monthError ? `${monthId}-error` : `${monthId}-help`}
                  onChange={(event) => {
                    setMonth(event.target.value)
                  }}
                />
                {monthError ? (
                  <FieldError id={`${monthId}-error`}>{monthError}</FieldError>
                ) : (
                  <FieldDescription id={`${monthId}-help`}>{STATEMENT_MONTH_HINT}</FieldDescription>
                )}
              </Field>
              <Field className="gap-1.5">
                <FieldLabel htmlFor={nameId}>{STATEMENT_NAME}</FieldLabel>
                <Input
                  id={nameId}
                  value={label}
                  maxLength={LABEL_MAX}
                  aria-describedby={`${nameId}-help`}
                  onChange={(event) => {
                    setLabel(event.target.value)
                  }}
                />
                <FieldDescription id={`${nameId}-help`}>{STATEMENT_NAME_HINT}</FieldDescription>
              </Field>
            </div>
          </section>
          {changed ? (
            <p role="status" className="text-ui text-muted-foreground">
              {CHANGED_SINCE}
            </p>
          ) : (
            <>
              <ProblemRows
                title={ROWS_NOT_READ}
                problems={shown.problems}
                more={more}
                rowWords={rowWords}
                moreWords={andMore}
              />
              <SampleLines preview={shown} />
            </>
          )}
          {shown.needs_columns || !shown.remembered || changed ? <RawRows preview={shown} /> : null}
          {!changed && !shown.needs_columns && shown.ready === 0 ? (
            <p role="status" data-slot="nothing-to-load" className="text-ui text-muted-foreground">
              {shown.already_loaded > 0 ? NOTHING_TO_LOAD : NOTHING_READABLE}
            </p>
          ) : null}
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {file && shown && (changed || shown.needs_columns) ? (
          <Button type="button" className="touch:h-11" aria-disabled={busy || undefined} onClick={checkAgain}>
            {CHECK_AGAIN}
          </Button>
        ) : shown && shown.ready > 0 ? (
          <Button
            type="button"
            className="touch:h-11"
            aria-disabled={busy || undefined}
            aria-busy={load.isPending || undefined}
            onClick={loadNow}
          >
            {loadLines(shown.ready)}
          </Button>
        ) : null}
        {file || fileError ? (
          <Button
            type="button"
            variant="outline"
            className="touch:h-11"
            disabled={busy}
            onClick={another}
          >
            {CHOOSE_ANOTHER}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" className="touch:h-11" onClick={close}>
          {CANCEL}
        </Button>
      </div>
    </div>
  )
}
