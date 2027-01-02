/**
 * One answer of the weekly report (PLAN-V35 T5-2): its question as the label, a box the person
 * types into directly, who wrote the words, and the save line under it. Built like the pre-read's
 * summaries (`apps/companies/meetings/pre-read/summaries.tsx`), whose save line it shares.
 *
 * - **Who wrote it:** the shared AI-made mark, short ("Written by AI"), until the words differ
 *   from AI's lines; then "Edited by you". An answer AI wrote nothing for has no mark. The page
 *   says "Check it before you send it." once, beside Send.
 * - **AI's lines that wait** (PLAN-V41 T3-6, choice 38): AI adds to the report each weekday, and
 *   never writes in a box the person changed or cleared. Its newer lines are right under that box:
 *   "Not in your answer yet.", with the same mark, and each line with "Add". Add puts the line
 *   under the person's own words and saves; the focus goes on to the next line, then to the answer.
 * - **Read-only** (a sent report, or a Viewer): the words as text, and "No answer." for an empty
 *   one, so an empty answer never looks like a part that didn't load.
 * - **Words a sent report doesn't have** (PLAN-V41 T3-9): it was sent from another tab or a phone
 *   while they were typed here. They stay under the answer in a box that can't be changed, with
 *   when it was sent, and "Copy". A box takes the focus from the one that went, so a letter still
 *   on its way is never a page's shortcut.
 * - **While AI drafts,** a still grey block at the box's size.
 */
import { Info } from 'lucide-react'
import { useId, useRef } from 'react'
import type { WeeklyAnswer } from '@/api/hooks/weekly-reports'
import { SaveNote } from '@/apps/companies/meetings/pre-read/save-note'
import { tooLongWords } from '@/apps/companies/meetings/pre-read/words'
import { AiMadeMark } from '@/components/ai-working'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ANSWER_MAX_CHARS, answerBy, waitingOf } from './rules'
import type { AnswerBox } from './use-answer'
import {
  ADD,
  ANSWER_PLACEHOLDER,
  COPY,
  NO_ANSWER,
  notInReportWords,
  questionOf,
  WAITING_NOTE,
} from './words'

/** "Written by AI" or "Edited by you", or nothing for words AI never wrote. */
function ByMark({ answer, text }: { answer: WeeklyAnswer; text: string }) {
  const by = answerBy(answer, text)
  return by === null ? null : <AiMadeMark brief edited={by === 'you'} />
}

/** An answer being written: still grey lines, as tall as the box. */
export function AnswerPending({ answer }: { answer: WeeklyAnswer }) {
  return (
    <div data-slot="weekly-answer" data-answer={answer.key} className="flex flex-col gap-2">
      <p className="text-ui font-semibold text-foreground">{questionOf(answer)}</p>
      <div
        aria-hidden="true"
        data-slot="answer-pending"
        className="flex min-h-24 flex-col gap-2 rounded-lg border px-3 py-2.5"
      >
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-11/12" />
        <Skeleton className="h-5 w-3/5" />
      </div>
    </div>
  )
}

/** Words typed here that the sent report doesn't have, with why, to copy. */
function NotInReport({ words, sentAt }: { words: string; sentAt: string | null }) {
  const noteId = useId()
  const boxId = useId()
  return (
    <div data-slot="weekly-left" className="mt-2 flex flex-col items-start gap-2">
      <label
        id={noteId}
        htmlFor={boxId}
        className="flex max-w-prose items-start gap-2 text-ui text-pretty text-foreground"
      >
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {notInReportWords(sentAt)}
      </label>
      <Textarea
        id={boxId}
        readOnly
        value={words}
        rows={2}
        className="max-w-full bg-muted text-body text-pretty"
      />
      <CopyButton text={words} label={COPY} />
    </div>
  )
}

/** An answer as text: a sent report's, or what a Viewer reads. `left`: words it doesn't have. */
export function AnswerText({
  answer,
  left = null,
  sentAt = null,
}: {
  answer: WeeklyAnswer
  left?: string | null
  sentAt?: string | null
}) {
  const text = answer.text.trim()
  return (
    <div data-slot="weekly-answer" data-answer={answer.key} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h4 className="text-ui font-semibold text-foreground">{questionOf(answer)}</h4>
        <ByMark answer={answer} text={answer.text} />
      </div>
      {text ? (
        <p className="max-w-prose text-body text-pretty whitespace-pre-line text-foreground">
          {text}
        </p>
      ) : (
        <p className="text-ui text-muted-foreground">{NO_ANSWER}</p>
      )}
      {left === null ? null : <NotInReport words={left} sentAt={sentAt} />}
    </div>
  )
}

/** AI's lines that wait under a box the person changed or cleared, each with "Add". */
function Waiting({
  lines,
  onAdd,
}: {
  lines: readonly string[]
  /** The line, and the button to put the focus on next: null when it was the last line. */
  onAdd: (line: string, next: HTMLElement | null) => void
}) {
  const noteId = useId()
  const list = useRef<HTMLUListElement>(null)
  if (lines.length === 0) return null
  return (
    <div data-slot="weekly-waiting" className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p id={noteId} className="text-caption text-muted-foreground">
          {WAITING_NOTE}
        </p>
        <AiMadeMark brief />
      </div>
      <ul ref={list} aria-labelledby={noteId} className="flex flex-col divide-y border-y">
        {lines.map((line, index) => (
          <li key={line} className="flex items-center justify-between gap-4 py-2">
            <p className="max-w-prose min-w-0 text-ui text-pretty break-words text-foreground">
              {line}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const buttons = [...(list.current?.querySelectorAll('button') ?? [])]
                onAdd(line, buttons[index + 1] ?? buttons[index - 1] ?? null)
              }}
            >
              {ADD}
              <span className="sr-only">, {line}</span>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** An answer the person can change: it saves as they go. */
export function AnswerField({ answer, box }: { answer: WeeklyAnswer; box: AnswerBox }) {
  const id = useId()
  const labelId = useId()
  const noteId = useId()
  const field = useRef<HTMLDivElement>(null)
  const wrong = box.tooLong || box.state === 'failed'
  return (
    <Field
      ref={field}
      data-slot="weekly-answer"
      data-answer={answer.key}
      data-invalid={wrong || undefined}
      // The focus lands here once the last waiting line is added: not in the box, which would open
      // a phone's keyboard.
      tabIndex={-1}
      aria-labelledby={labelId}
      className="gap-2 rounded-sm focus-visible:outline-offset-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <FieldLabel id={labelId} htmlFor={id} className="text-ui font-semibold text-foreground">
          {questionOf(answer)}
        </FieldLabel>
        <ByMark answer={answer} text={box.text} />
      </div>
      <Textarea
        id={id}
        value={box.text}
        rows={4}
        placeholder={ANSWER_PLACEHOLDER}
        aria-invalid={wrong || undefined}
        aria-describedby={noteId}
        // Reading text: 16px, and an iPhone doesn't zoom in on focus.
        className="min-h-24 max-w-full text-body text-pretty"
        onChange={(event) => {
          box.change(event.target.value)
        }}
        onFocus={box.enter}
        onBlur={box.leave}
      />
      <Waiting
        lines={waitingOf(answer, box.text)}
        onAdd={(line, next) => {
          box.add(line)
          ;(next ?? field.current)?.focus({ preventScroll: true })
        }}
      />
      <SaveNote
        id={noteId}
        state={box.state}
        problem={box.problem}
        tooLong={box.tooLong ? tooLongWords(box.text.trim().length, ANSWER_MAX_CHARS) : null}
        onRetry={box.retry}
      />
    </Field>
  )
}
