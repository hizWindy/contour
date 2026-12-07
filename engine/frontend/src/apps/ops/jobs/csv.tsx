/**
 * "Load the old tool's jobs" (PLAN-V35 T4-3, choice 29): the CSV file exported from the tool Ops
 * used before. Nothing is saved until the person has seen what the file would do.
 *
 * 1. **Pick the file.** A file over 2 MB, or one that isn't a CSV, is refused here in plain
 *    words, before anything is sent.
 * 2. **The preview.** How many rows would load as new jobs, how many are loaded already, and how
 *    many can't be read, each of those with its row number and why. Then which column is which:
 *    the server's guess from the column names, or the ones picked for this file's columns last
 *    time, and the first rows as they would load. Changing a column needs "Check again" before
 *    the load, so what loads is always what was shown.
 * 3. **Load.** The dialog's one Navy button says how many: "Load 12 jobs". The same file twice
 *    loads nothing twice (the server knows each row), and the preview says so first.
 *
 * A file the server can't read (422) or finds too large (413) shows the server's own words, with
 * "Pick another file".
 */
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { toApiProblem, type ApiProblem } from '@/api/client'
import {
  useLoadJobCsv,
  usePreviewJobCsv,
  type CsvColumns,
  type JobCsvPreview,
} from '@/api/hooks/ops'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { changeDetail } from '@/lib/problems'
import { fileProblem } from './csv-file'
import { PickField } from './fields'
import {
  ALREADY_THERE,
  andMore,
  CANCEL,
  CHECK_AGAIN,
  CHOOSE_ANOTHER,
  CLIENT_COLUMN_NEEDED,
  COLUMNS_CHANGED,
  COLUMNS_GUESSED,
  COLUMNS_REMEMBERED,
  CSV_FIELD_WORDS,
  CSV_FIELDS,
  FILE_HELP,
  FIRST_ROWS,
  LOAD_FILE_LEAD,
  LOAD_FILE_TITLE,
  loadedWords,
  loadJobs,
  NO_COLUMN,
  NO_SITE,
  NOTHING_TO_LOAD,
  PICK_FILE,
  previewWords,
  READING_FILE,
  rowWords,
  ROWS_NOT_READ,
  SAMPLE_HEADS,
  WHICH_COLUMNS,
  WILL_LOAD,
} from './words'

const NONE = '__none__'

function sameColumns(one: CsvColumns, two: CsvColumns): boolean {
  return CSV_FIELDS.every((field) => (one[field] ?? '') === (two[field] ?? ''))
}

function Problem({ problem }: { problem: ApiProblem }) {
  const detail = changeDetail(problem)
  return (
    <div role="alert" className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3 text-ui">
      <p className="font-semibold">{problem.title}</p>
      {detail ? <p className="text-muted-foreground">{detail}</p> : null}
    </div>
  )
}

function Preview({
  preview,
  columns,
  onColumn,
  changed,
}: {
  preview: JobCsvPreview
  columns: CsvColumns
  onColumn: (field: string, header: string | null) => void
  /** A column was changed since this preview was made. */
  changed: boolean
}) {
  const choices = [
    { value: NONE, label: NO_COLUMN },
    ...preview.header.map((header) => ({ value: header, label: header })),
  ]
  const more = preview.problems_total - preview.problems.length
  return (
    <div className="flex flex-col gap-5">
      <p data-slot="csv-summary" className="text-ui">
        {previewWords(preview)}
      </p>
      <section aria-label={WHICH_COLUMNS} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-ui font-semibold">{WHICH_COLUMNS}</h3>
          <p className="text-caption text-muted-foreground">
            {preview.remembered ? COLUMNS_REMEMBERED : COLUMNS_GUESSED}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
          {CSV_FIELDS.map((field) => (
            <PickField
              key={field}
              label={CSV_FIELD_WORDS[field] ?? field}
              value={columns[field] ?? NONE}
              choices={choices}
              error={field === 'client' && !columns.client ? CLIENT_COLUMN_NEEDED : undefined}
              onChange={(value) => {
                onColumn(field, value === NONE ? null : value)
              }}
            />
          ))}
        </div>
      </section>
      {changed ? (
        <p role="status" className="text-ui text-muted-foreground">
          {COLUMNS_CHANGED}
        </p>
      ) : (
        <>
          {preview.problems_total > 0 ? (
            <section aria-label={ROWS_NOT_READ} className="flex flex-col gap-2">
              <h3 className="text-ui font-semibold">{ROWS_NOT_READ}</h3>
              <ul className="flex flex-col gap-1 text-ui">
                {preview.problems.map((problem) => (
                  <li key={problem.row}>
                    <span className="font-semibold tabular-nums">{rowWords(problem.row)}:</span>{' '}
                    {problem.reason}
                  </li>
                ))}
              </ul>
              {more > 0 ? (
                <p className="text-caption text-muted-foreground">{andMore(more)}</p>
              ) : null}
            </section>
          ) : null}
          {preview.sample.length > 0 ? (
            <section aria-label={FIRST_ROWS} className="flex flex-col gap-2">
              <h3 className="text-ui font-semibold">{FIRST_ROWS}</h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-left text-ui">
                  <thead className="bg-muted/40 text-caption text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {SAMPLE_HEADS.row}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {SAMPLE_HEADS.client}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {SAMPLE_HEADS.site}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {SAMPLE_HEADS.stage}
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {SAMPLE_HEADS.state}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {preview.sample.map((row) => (
                      <tr key={row.row}>
                        <td className="px-3 py-2 tabular-nums">{String(row.row)}</td>
                        <td className="px-3 py-2 break-words">{row.client_name}</td>
                        <td className="px-3 py-2 break-words text-muted-foreground">
                          {row.site_address.trim() || NO_SITE}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{row.stage_label}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {row.already_loaded ? (
                            <span className="text-muted-foreground">{ALREADY_THERE}</span>
                          ) : (
                            WILL_LOAD
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}

function CsvSteps({ onClose }: { onClose: () => void }) {
  const fileId = useId()
  const input = useRef<HTMLInputElement>(null)
  const preview = usePreviewJobCsv()
  const load = useLoadJobCsv()
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  /** The columns as the pickers show them. */
  const [columns, setColumns] = useState<CsvColumns>({})
  const shown = preview.data
  const changed = shown ? !sameColumns(columns, shown.columns) : false
  const failed = preview.error ?? load.error

  const check = (picked: File, withColumns: CsvColumns | null): void => {
    load.reset()
    preview.mutate(
      { file: picked, columns: withColumns },
      {
        onSuccess: (data) => {
          setColumns(data.columns)
        },
      },
    )
  }

  const pick = (picked: File | undefined): void => {
    if (!picked) return
    const problem = fileProblem(picked)
    setFileError(problem)
    preview.reset()
    load.reset()
    setColumns({})
    setFile(problem ? null : picked)
    if (!problem) check(picked, null)
  }

  const another = (): void => {
    preview.reset()
    load.reset()
    setFile(null)
    setFileError(null)
    setColumns({})
    if (input.current) {
      input.current.value = ''
      input.current.focus()
    }
  }

  const loadNow = (): void => {
    if (!file || !shown || changed || load.isPending || shown.ready === 0) return
    load.mutate(
      { file, columns },
      {
        onSuccess: (done) => {
          toast(loadedWords(done))
          onClose()
        },
      },
    )
  }

  const busy = preview.isPending || load.isPending
  return (
    <div className="flex flex-col gap-5">
      <Field data-invalid={fileError ? true : undefined} className="gap-1.5">
        <FieldLabel htmlFor={fileId}>{PICK_FILE}</FieldLabel>
        <Input
          ref={input}
          id={fileId}
          type="file"
          accept=".csv,text/csv"
          aria-invalid={fileError ? true : undefined}
          aria-describedby={fileError ? `${fileId}-error` : `${fileId}-help`}
          className="h-auto py-1.5"
          onChange={(event) => {
            pick(event.target.files?.[0])
          }}
        />
        {fileError ? (
          <FieldError id={`${fileId}-error`}>{fileError}</FieldError>
        ) : (
          <FieldDescription id={`${fileId}-help`}>{FILE_HELP}</FieldDescription>
        )}
      </Field>
      {preview.isPending ? (
        <Pending label={READING_FILE}>
          <SkeletonLines count={5} />
        </Pending>
      ) : failed ? (
        <Problem problem={toApiProblem(failed)} />
      ) : shown ? (
        <Preview
          preview={shown}
          columns={columns}
          changed={changed}
          onColumn={(field, header) => {
            setColumns((before) => {
              const next = { ...before }
              if (header === null) delete next[field]
              else next[field] = header
              return next
            })
          }}
        />
      ) : null}
      {shown && !changed && !failed && shown.ready === 0 && !shown.needs_columns ? (
        <p role="status" className="text-ui text-muted-foreground">
          {NOTHING_TO_LOAD}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {file && shown && changed ? (
          <Button
            type="button"
            className="touch:h-11"
            aria-disabled={busy || !columns.client || undefined}
            onClick={() => {
              if (!busy && columns.client) check(file, columns)
            }}
          >
            {CHECK_AGAIN}
          </Button>
        ) : shown && !failed && shown.ready > 0 ? (
          <Button
            type="button"
            className="touch:h-11"
            aria-disabled={busy || undefined}
            onClick={loadNow}
          >
            {loadJobs(shown.ready)}
          </Button>
        ) : null}
        {file || failed ? (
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
        <Button type="button" variant="ghost" className="touch:h-11" onClick={onClose}>
          {CANCEL}
        </Button>
      </div>
    </div>
  )
}

export interface CsvDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function CsvDialog({ open, onOpenChange }: CsvDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{LOAD_FILE_TITLE}</DialogTitle>
          <DialogDescription>{LOAD_FILE_LEAD}</DialogDescription>
        </DialogHeader>
        {/* Drawn only while open, so each opening starts with no file. */}
        {open ? (
          <CsvSteps
            onClose={() => {
              onOpenChange(false)
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
