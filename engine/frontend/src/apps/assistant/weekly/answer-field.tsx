/**
 * One answer of the weekly report (PLAN-V35 T5-2): its question as the label, a box the person
 * types into directly, who wrote the words, and the save line under it. Built like the pre-read's
 * summaries (`apps/companies/meetings/pre-read/summaries.tsx`), whose save line it shares.
 *
 * - **Who wrote it:** the shared AI-made mark, short ("Written by AI"), until the words differ
 *   from AI's lines; then "Edited by you". An answer AI wrote nothing for has no mark. The page
 *   says "Check it before you send it." once, beside Send.
 * - **Read-only** (a sent report, or a Viewer): the words as text, and "No answer." for an empty
 *   one, so an empty answer never looks like a part that didn't load.
 * - **While AI drafts,** a still grey block at the box's size.
 */
import { useId } from 'react'
import type { WeeklyAnswer } from '@/api/hooks/weekly-reports'
import { SaveNote } from '@/apps/companies/meetings/pre-read/your-part'
import { tooLongWords } from '@/apps/companies/meetings/pre-read/words'
import { AiMadeMark } from '@/components/ai-working'
import { Field, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ANSWER_MAX_CHARS, answerBy } from './rules'
import type { AnswerBox } from './use-answer'
import { ANSWER_PLACEHOLDER, NO_ANSWER, questionOf } from './words'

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

/** An answer as text: a sent report's, or what a Viewer reads. */
export function AnswerText({ answer }: { answer: WeeklyAnswer }) {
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
    </div>
  )
}

/** An answer the person can change: it saves as they go. */
export function AnswerField({ answer, box }: { answer: WeeklyAnswer; box: AnswerBox }) {
  const id = useId()
  const noteId = useId()
  const wrong = box.tooLong || box.state === 'failed'
  return (
    <Field
      data-slot="weekly-answer"
      data-answer={answer.key}
      data-invalid={wrong || undefined}
      className="gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <FieldLabel htmlFor={id} className="text-ui font-semibold text-foreground">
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
