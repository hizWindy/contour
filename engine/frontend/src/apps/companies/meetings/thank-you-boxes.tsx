/**
 * The thank-you email's two boxes, the subject and the email, each open to type in from the start
 * (PLAN-V41 T3-4). They save by themselves (`thank-you-save.ts`): one line for the two says where
 * the save stands (`SaveNote`, whose id is `saveId`).
 *
 * What only one box needs is right under that box: that it is too long, or that it was left empty
 * and has its last words back.
 */
import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { tooLongWords } from './pre-read/words'
import type { EmailPart } from './thank-you-kept'
import { EMAIL_MAX, isTooLong, type ThankYouBoxes } from './thank-you-save'
import { EMAIL, SUBJECT, WORDS_ARE_BACK } from './thank-you-words'

/** Reading text: 16px where a finger taps it, so an iPhone doesn't zoom in on focus. */
const TOUCH_TEXT = 'touch:text-body max-sm:text-body'

export function EmailBoxes({ boxes, saveId }: { boxes: ThankYouBoxes; saveId: string }) {
  const subjectId = useId()
  const subjectNoteId = useId()
  const bodyId = useId()
  const bodyNoteId = useId()

  /** What is wrong with one box, or what happened to it. Null: nothing. */
  const noteOf = (part: EmailPart): { words: string; wrong: boolean } | null => {
    if (isTooLong(part, boxes.text[part])) {
      const count = boxes.text[part].trim().length
      return { words: tooLongWords(count, EMAIL_MAX[part]), wrong: true }
    }
    return boxes.refilled === part ? { words: WORDS_ARE_BACK, wrong: false } : null
  }
  const box = (part: EmailPart, noteId: string) => ({
    value: boxes.text[part],
    'aria-invalid': noteOf(part)?.wrong || undefined,
    'aria-describedby': noteOf(part) ? `${noteId} ${saveId}` : saveId,
    onFocus: () => {
      boxes.enter(part)
    },
    onBlur: () => {
      boxes.leave(part)
    },
  })
  const noteLine = (part: EmailPart, id: string) => {
    const note = noteOf(part)
    return note ? (
      <p
        id={id}
        role="status"
        className={cn(
          'text-caption tabular-nums',
          note.wrong ? 'text-destructive-ink' : 'text-muted-foreground',
        )}
      >
        {note.words}
      </p>
    ) : null
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={subjectId}>{SUBJECT}</Label>
        <Input
          {...box('subject', subjectNoteId)}
          id={subjectId}
          autoComplete="off"
          className={TOUCH_TEXT}
          onChange={(event) => {
            boxes.change('subject', event.target.value)
          }}
        />
        {noteLine('subject', subjectNoteId)}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={bodyId}>{EMAIL}</Label>
        <Textarea
          {...box('body', bodyNoteId)}
          id={bodyId}
          rows={10}
          className={cn('min-h-40 text-pretty', TOUCH_TEXT)}
          onChange={(event) => {
            boxes.change('body', event.target.value)
          }}
        />
        {noteLine('body', bodyNoteId)}
      </div>
    </div>
  )
}
