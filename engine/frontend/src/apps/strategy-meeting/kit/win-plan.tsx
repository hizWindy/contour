/**
 * A project's win plan (PLAN-V38 T6-1, choice 14), as the panel and the meeting screen show it:
 * who decides, what to pitch and the main risk, each with where it came from in one quiet line
 * under it (DESIGN.md "Where an AI line came from"), and up to 2 questions to ask in the meeting.
 *
 * Presentational: the page adds who wrote it (`AiMadeMark`), and links a source where the person
 * may open it (`source`). A source's words are the server's, ready to show ("Research report, 3
 * Dec"). A screen reader hears "Source:" before them.
 */
import type { ReactNode } from 'react'
import { SOURCE } from '@/components/sources/words'
import { cn } from '@/lib/utils'

/** One line, as the server sends it. */
export interface WinPlanLineData {
  kind: string
  /** "Who decides". */
  label: string
  text: string
  /** Where it came from, in words: "Research report, 3 Dec". */
  source: string
}

export interface WinPlanLinesProps<Line extends WinPlanLineData> {
  lines: readonly Line[]
  /** A line's source, under its text. Left out: its words. */
  source?: (line: Line) => ReactNode
  className?: string
}

export function WinPlanLines<Line extends WinPlanLineData>({
  lines,
  source,
  className,
}: WinPlanLinesProps<Line>) {
  return (
    <dl data-slot="win-plan-lines" className={cn('flex flex-col gap-3', className)}>
      {lines.map((line) => (
        <div key={line.kind} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-caption text-muted-foreground">{line.label}</dt>
          <dd className="flex min-w-0 flex-col items-start gap-0.5">
            <span className="text-ui text-pretty break-words">{line.text}</span>
            <span className="flex max-w-full min-w-0 flex-wrap items-center text-caption text-pretty text-muted-foreground">
              <span className="sr-only">{SOURCE}: </span>
              {source ? source(line) : line.source}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The questions to ask in the meeting, 2 at most. */
export function AskList({
  questions,
  className,
}: {
  questions: readonly string[]
  className?: string
}) {
  return (
    <ul
      className={cn(
        'flex list-disc flex-col gap-1 pl-5 text-ui marker:text-muted-foreground',
        className,
      )}
    >
      {questions.map((question) => (
        <li key={question} className="text-pretty break-words">
          {question}
        </li>
      ))}
    </ul>
  )
}

/**
 * A source link's look under an AI line: the caption's quieter ink with a faint underline that
 * darkens on hover, as the shared source line's (`SourceLine`). For `SourceLink`'s `className`.
 */
export const QUIET_LINK =
  'text-caption text-muted-foreground decoration-input hover:text-foreground hover:decoration-current'
