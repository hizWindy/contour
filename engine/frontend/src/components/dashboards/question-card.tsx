/**
 * The top of every dashboard (PLAN-V30 "Decided in chat" 3): the one question it answers, and
 * today's answer. "This report answers", the question, then the answer: a verdict word and one
 * sentence, like "Not yet. 12 of 16 first meetings booked. Leads stall after the first call." The
 * server's code writes the answer (choice 4); this card only lays it out. With no verdict (the
 * headline number has no target), the answer is the sentence alone.
 *
 * The answer is the biggest text on the dashboard (24px), the verdict in the heavier weight. It is
 * reading text, so it stops at about 65 characters a line. Under it: when the numbers were counted,
 * and any notes on how they were counted ("The BD team isn't set yet, so ..."), each with its icon.
 *
 * **On one screen** (`compact`, PLAN-V31 choice 28): a strip. The question in the quieter ink and
 * today's answer at 18px run on one line where there is room, the counted time and the notes share
 * one small line under them (a note too long for it ends with "..." and shows whole on hover), and
 * the report's quick actions sit at its right (`actions`). "This report answers" is said to a
 * screen reader only.
 *
 * **A note under the answer** (`note`, PLAN-V35 T5-4): what changed since last week, when the
 * report has one. The page draws it; this card only gives it its place, under the answer line and
 * above the counted time. The answer line itself never changes with it.
 */
import { Info } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import type { DashAnswer } from './types'
import { ANSWERS, verdictWords } from './words'

export interface QuestionCardProps {
  /** "Are we booking enough first meetings, and where do leads stall?" */
  question: string
  answer: DashAnswer
  /** When the numbers were counted, in words: "Counted at 7:02 am from HubSpot's copy." */
  asOf?: string | null
  /** How the numbers were counted, when it matters, in plain sentences (the server's notices). */
  notes?: readonly string[] | null
  /** One screen's strip (PLAN-V31 choice 28): the same words, in less room. */
  compact?: boolean
  /** The report's quick actions, at the strip's right (or under the answer, when narrow). */
  actions?: ReactNode
  /** What changed, under the answer line (PLAN-V35 T5-4). Nothing: no room is kept for it. */
  note?: ReactNode
  className?: string
}

/**
 * The notes, each with its icon: one under another, or on one screen's strip side by side on one
 * line, each ending with "..." when too long, whole on hover and to a screen reader.
 */
function Notes({ notes, inline = false }: { notes: readonly string[]; inline?: boolean }) {
  return (
    <ul
      data-slot="question-notes"
      className={cn('flex gap-1', inline ? 'min-w-0 flex-1 gap-x-4' : 'flex-col')}
    >
      {notes.map((note, index) => (
        <li
          key={index}
          title={inline ? note : undefined}
          className={cn(
            'flex items-start gap-1.5 text-caption text-pretty text-muted-foreground',
            inline ? 'min-w-0 flex-1' : 'max-w-prose',
          )}
        >
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {inline ? <span className="min-w-0 truncate">{note}</span> : note}
        </li>
      ))}
    </ul>
  )
}

/** The answer: the verdict in the heavier weight, then the sentence. */
function Answer({ verdict, sentence }: { verdict: string | null; sentence: string }) {
  return (
    <>
      {verdict ? (
        <>
          <span className="font-semibold">{verdict}</span>{' '}
        </>
      ) : null}
      {sentence}
    </>
  )
}

export function QuestionCard({
  question,
  answer,
  asOf,
  notes,
  compact = false,
  actions,
  note,
  className,
}: QuestionCardProps) {
  const questionId = useId()
  const verdict = answer.verdict?.trim() ? verdictWords(answer.verdict) : null
  const shownNotes = (notes ?? []).filter((note) => note.trim() !== '')
  if (compact) {
    return (
      <DashCard
        size="sm"
        role="region"
        aria-labelledby={questionId}
        data-slot="question-card"
        className={cn('@container gap-2', className)}
      >
        <div className="flex flex-col gap-3 px-(--card-spacing) @3xl:flex-row @3xl:items-center @3xl:gap-6">
          <div className="min-w-0 flex-1 text-pretty">
            <p className="sr-only">{ANSWERS}</p>
            {/* The question, then today's answer, on one line where there is room. */}
            <h2 id={questionId} className="inline text-ui font-semibold text-muted-foreground">
              {question}
            </h2>{' '}
            <p className="inline text-section text-foreground">
              <Answer verdict={verdict} sentence={answer.sentence} />
            </p>
          </div>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </div>
        {note}
        {asOf || shownNotes.length > 0 ? (
          <div className="flex items-start gap-x-4 px-(--card-spacing)">
            {asOf ? <p className="shrink-0 text-caption text-muted-foreground">{asOf}</p> : null}
            {shownNotes.length > 0 ? <Notes notes={shownNotes} inline /> : null}
          </div>
        ) : null}
      </DashCard>
    )
  }
  return (
    <DashCard
      role="region"
      aria-labelledby={questionId}
      data-slot="question-card"
      className={cn('gap-4', className)}
    >
      <div className="flex flex-col gap-1 px-6">
        <p className="text-caption text-muted-foreground">{ANSWERS}</p>
        <h2 id={questionId} className="text-section font-semibold text-balance text-foreground">
          {question}
        </h2>
      </div>
      <p className="max-w-prose px-6 text-title text-pretty text-foreground">
        <Answer verdict={verdict} sentence={answer.sentence} />
      </p>
      {actions ? <div className="px-6">{actions}</div> : null}
      {note}
      {asOf || shownNotes.length > 0 ? (
        <div className="flex flex-col gap-1 px-6">
          {asOf ? <p className="text-caption text-muted-foreground">{asOf}</p> : null}
          {shownNotes.length > 0 ? <Notes notes={shownNotes} /> : null}
        </div>
      ) : null}
    </DashCard>
  )
}
