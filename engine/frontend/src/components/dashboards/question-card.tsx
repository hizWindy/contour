/**
 * The top of every dashboard (PLAN-V30 "Decided in chat" 3): the one question it answers, and
 * today's answer. "This dashboard answers", the question, then the answer: a verdict word and one
 * sentence, like "Not yet. 12 of 16 first meetings booked. Leads stall after the first call." The
 * server's code writes the answer (choice 4); this card only lays it out. With no verdict (the
 * headline number has no target), the answer is the sentence alone.
 *
 * The answer is the biggest text on the dashboard (24px), the verdict in the heavier weight. It is
 * reading text, so it stops at about 65 characters a line. Under it: when the numbers were counted,
 * and any notes on how they were counted ("The BD team isn't set yet, so ..."), each with its icon.
 */
import { Info } from 'lucide-react'
import { useId } from 'react'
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
  className?: string
}

export function QuestionCard({ question, answer, asOf, notes, className }: QuestionCardProps) {
  const questionId = useId()
  const verdict = answer.verdict?.trim() ? verdictWords(answer.verdict) : null
  const shownNotes = (notes ?? []).filter((note) => note.trim() !== '')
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
        {verdict ? (
          <>
            <span className="font-semibold">{verdict}</span>{' '}
          </>
        ) : null}
        {answer.sentence}
      </p>
      {asOf || shownNotes.length > 0 ? (
        <div className="flex flex-col gap-1 px-6">
          {asOf ? <p className="text-caption text-muted-foreground">{asOf}</p> : null}
          {shownNotes.length > 0 ? (
            <ul data-slot="question-notes" className="flex flex-col gap-1">
              {shownNotes.map((note, index) => (
                <li
                  key={index}
                  className="flex max-w-prose items-start gap-1.5 text-caption text-pretty text-muted-foreground"
                >
                  <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  {note}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </DashCard>
  )
}
