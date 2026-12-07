/**
 * The file box of Card coding's two sheets (PLAN-V35 T3-4): a CSV file, checked before it is sent
 * (its name, that it isn't empty, and its size against the server's limit), with the refusal in
 * plain words under the box. The server's own refusal (413, 422) shows in the same place.
 */
import { useId, type Ref } from 'react'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PICK_FILE } from './words'

export interface CsvFieldProps {
  /** What is wrong with the file: ours before it is sent, or the server's after. */
  error: string | null
  help: string
  disabled?: boolean
  onPick: (file: File | undefined) => void
  ref?: Ref<HTMLInputElement>
}

export function CsvField({ error, help, disabled = false, onPick, ref }: CsvFieldProps) {
  const id = useId()
  return (
    <Field data-invalid={error ? true : undefined} className="gap-1.5">
      <FieldLabel htmlFor={id}>{PICK_FILE}</FieldLabel>
      <Input
        ref={ref}
        id={id}
        type="file"
        accept=".csv,text/csv"
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : `${id}-help`}
        className="h-auto py-1.5 touch:py-2.5"
        onChange={(event) => {
          onPick(event.target.files?.[0])
        }}
      />
      {error ? (
        <FieldError id={`${id}-error`} data-slot="file-problem">
          {error}
        </FieldError>
      ) : (
        <FieldDescription id={`${id}-help`}>{help}</FieldDescription>
      )}
    </Field>
  )
}

/** The rows of a file that can't be read, each with its row number and why. */
export function ProblemRows({
  title,
  problems,
  more,
  rowWords,
  moreWords,
}: {
  title: string
  problems: readonly { row: number; reason: string }[]
  more: number
  rowWords: (row: number) => string
  moreWords: (count: number) => string
}) {
  if (problems.length === 0) return null
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-ui font-semibold">{title}</h3>
      <ul className="flex flex-col gap-1 text-ui">
        {problems.map((problem) => (
          <li key={problem.row} className="break-words">
            <span className="font-semibold tabular-nums">{rowWords(problem.row)}:</span>{' '}
            {problem.reason}
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="text-caption text-muted-foreground">{moreWords(more)}</p> : null}
    </section>
  )
}
