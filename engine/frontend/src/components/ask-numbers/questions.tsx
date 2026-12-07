/**
 * "I can answer questions like…" (PLAN-V35 T5-5, choice 36): the fixed list of questions this
 * person may ask, by their ticks, grouped by the report each is counted on. A click asks the
 * question by its key, so code counts it and AI is never asked.
 *
 * Each question is a button as wide as the list, 36px tall (44px on touch). The one being counted
 * is marked busy, and the others wait, so a second click asks nothing twice.
 */
import { useId } from 'react'
import type { NumbersQuestion } from '@/api/hooks/report-helpers'
import { cn } from '@/lib/utils'
import { CAN_ANSWER } from './words'

export interface QuestionListProps {
  /** The line over the list: the server's, "I can answer questions like…". */
  lead?: string | null
  questions: readonly NumbersQuestion[]
  onPick: (question: NumbersQuestion) => void
  /** The key of the question being counted now. */
  busy?: string | null
  /** Any question is being answered: the buttons wait. */
  waiting?: boolean
  className?: string
}

/** The questions by report, in the order they came (the reports' own order). */
function byReport(questions: readonly NumbersQuestion[]): [string, NumbersQuestion[]][] {
  const groups = new Map<string, NumbersQuestion[]>()
  for (const question of questions) {
    const group = groups.get(question.report) ?? []
    group.push(question)
    groups.set(question.report, group)
  }
  return [...groups.entries()]
}

export function QuestionList({
  lead,
  questions,
  onPick,
  busy = null,
  waiting = false,
  className,
}: QuestionListProps) {
  const leadId = useId()
  if (questions.length === 0) return null
  return (
    <section
      aria-labelledby={leadId}
      data-slot="numbers-questions"
      className={cn('flex flex-col gap-3', className)}
    >
      <h3 id={leadId} className="text-ui font-semibold text-foreground">
        {lead?.trim() || CAN_ANSWER}
      </h3>
      {byReport(questions).map(([report, group]) => (
        <div key={report} className="flex flex-col gap-1">
          <h4 className="text-caption text-muted-foreground">{report}</h4>
          <ul className="flex flex-col divide-y overflow-hidden rounded-lg border">
            {group.map((question) => (
              <li key={question.key}>
                <button
                  type="button"
                  data-question={question.key}
                  aria-busy={busy === question.key || undefined}
                  aria-disabled={waiting || undefined}
                  onClick={() => {
                    if (!waiting) onPick(question)
                  }}
                  className={cn(
                    'flex min-h-9 w-full items-center px-3 py-1.5 text-left text-ui text-pretty text-foreground transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2 touch:min-h-11',
                    waiting && 'text-muted-foreground',
                  )}
                >
                  {question.words}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
