/**
 * The thank-you email after a meeting (PLAN-V41 T3-4, choice 36): the draft that waits once I sent
 * the meeting's notes, or answered "How did it go?". On a held meeting in Meetings
 * (`thank-you-fold.tsx`), and in Calendar's "How did it go?" (`calendar/booking/thank-you-after.tsx`).
 *
 * - **AI drafts, and a person sends** (choice 30). I check it, change it, copy it, and send it from
 *   Outlook. Contour emails no client, and the guest's address is never shown or copied: only
 *   "To Jo Sample, Northwind".
 * - **While it is written,** the app's own AI part, with its two steps. It is asked for again every 2
 *   seconds. When new notes are going in, the email from before stays under it, and can be changed.
 * - **The subject and the email are open boxes** that save by themselves (`thank-you-boxes.tsx`).
 * - **Once its task is in HubSpot,** "Task added" with its day is in place of "Make it a task"
 *   (`thank-you-added.ts`, T2-11).
 * - **When it couldn't be written,** the part says why, with Try again when the server allows it.
 * - **A Viewer** reads it and can copy it: nothing to type in, and no task.
 * - **Nothing at all,** not even the heading, when there is no draft, when the helper is off, and for
 *   someone without the Meetings tick, for whom nothing is asked.
 *
 * It looks as a deal's suggested email does: both are the shared email part (`email-draft`).
 */
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { problemKind } from '@/api/connection'
import { useMe } from '@/api/hooks'
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import {
  useThankYou,
  useTryThankYouAgain,
  type ThankYou,
  type ThankYouOf,
} from '@/api/hooks/thank-you'
import { openCard } from '@/apps/assistant/card/store'
import { useCan, useCanWrite } from '@/auth/can'
import { AiMadeMark, AiWorking, aiTask } from '@/components/ai-working'
import { EmailDraft, EmailWords } from '@/components/email-draft'
import { Button } from '@/components/ui/button'
import { useHandOnFocus } from '@/lib/focus'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { SaveNote } from './pre-read/save-note'
import { useThankYouTaskDay } from './thank-you-added'
import { EmailBoxes } from './thank-you-boxes'
import { useThankYouBoxes, type WrittenThankYou } from './thank-you-save'
import { thankYouTask } from './thank-you-task'
import {
  CHECK_IT,
  IT_IS_HERE,
  LOAD_FAILED,
  NEWER_NOTES,
  taskAddedWords,
  THANK_YOU,
  THE_CLIENT,
  toWords,
  TRY_AGAIN,
} from './thank-you-words'

const PART = 'thank-you'

/** There is an email in it: written before, or just now. */
function isWritten(out: ThankYou): out is WrittenThankYou {
  return out.id !== null && out.subject !== null && out.body !== null
}

/** "Try again", after a writing that failed. As it goes, the focus stays on this part. */
function TryAgain({ id }: { id: string }) {
  const own = useRef<HTMLButtonElement>(null)
  const again = useTryThankYouAgain()
  useHandOnFocus(own, (button) => {
    button.closest<HTMLElement>(`[data-slot="${PART}"]`)?.focus({ preventScroll: true })
  })
  return (
    <Button
      ref={own}
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11 aria-disabled:opacity-50"
      aria-disabled={again.isPending || undefined}
      onClick={() => {
        if (!again.isPending) again.mutate(id, { onError: toastProblem })
      }}
    >
      <RefreshCw aria-hidden="true" />
      {TRY_AGAIN}
    </Button>
  )
}

/** Who it is for, who wrote it, and the notes it is from. */
function Head({ draft, edited }: { draft: WrittenThankYou; edited: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 break-words text-foreground">
          {toWords(draft.person_name, draft.company_name)}
        </p>
        {edited || draft.ai_written ? <AiMadeMark brief edited={edited} /> : null}
      </div>
      {draft.source ? (
        <p className="text-caption text-pretty text-muted-foreground">{draft.source}</p>
      ) : null}
    </div>
  )
}

/** What was kept out of it, as the client would read it. */
function LeftOut({ draft }: { draft: WrittenThankYou }) {
  return draft.left_out ? (
    <p className="text-caption text-pretty text-muted-foreground">{draft.left_out}</p>
  ) : null
}

/** The email, to check and change. */
function EmailToChange({ draft }: { draft: WrittenThankYou }) {
  const signIn = useMe().data
  const saveId = useId()
  const boxes = useThankYouBoxes(draft)
  const taskDay = useThankYouTaskDay(draft.id)
  return (
    <>
      <Head draft={draft} edited={boxes.edited} />
      {draft.error && draft.state !== 'drafting' ? (
        // The email is the one from before the newest notes.
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="flex items-start gap-2 text-pretty text-review-ink">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {draft.error}
          </p>
          {draft.can_try_again ? <TryAgain id={draft.id} /> : null}
        </div>
      ) : null}
      <EmailDraft
        under={<LeftOut draft={draft} />}
        note={CHECK_IT}
        status={
          <SaveNote
            id={saveId}
            state={boxes.state}
            problem={boxes.problem}
            tooLong={null}
            onRetry={boxes.retry}
          />
        }
        copies={boxes.text.body}
        onTask={() => {
          const by = signIn?.state === 'signed_in' ? signIn.user.id : null
          openCard({ kind: 'draft', draft: thankYouTask(draft, boxes.text, by) })
        }}
        taskAdded={taskDay ? taskAddedWords(taskDay) : null}
      >
        <EmailBoxes boxes={boxes} saveId={saveId} />
      </EmailDraft>
    </>
  )
}

/** The email as text, for a Viewer. */
function EmailToRead({ draft }: { draft: WrittenThankYou }) {
  return (
    <>
      <Head draft={draft} edited={draft.edited} />
      <EmailDraft under={<LeftOut draft={draft} />} note={CHECK_IT} copies={draft.body}>
        <EmailWords
          subject={draft.subject}
          lines={draft.body.split('\n').filter((line) => line.trim() !== '')}
        />
      </EmailDraft>
    </>
  )
}

/** The draft, as the server has it now. `companyName`: the meeting's, until the draft says who. */
export function ThankYouDraft({
  out,
  companyName,
}: {
  out: ThankYou
  companyName: string | null | undefined
}) {
  const canWrite = useCanWrite('companies.meetings')
  // "We'll tell you when it's done" only while the top bar follows it.
  const followed = useAiWorkFollows('thank_you', out.id)
  // A screen reader hears that it came. One that was here already says nothing.
  const [waited, setWaited] = useState(false)
  if (out.state === 'drafting' && !waited) setWaited(true)
  const name = out.person_name ?? out.company_name ?? companyName?.trim()
  const written = isWritten(out) ? out : null
  return (
    <div
      data-slot={PART}
      data-state={out.state}
      tabIndex={-1}
      className="flex flex-col gap-4 text-ui outline-none"
    >
      {out.state === 'drafting' || out.state === 'failed' ? (
        <AiWorking
          {...aiTask('thank_you', name || THE_CLIENT)}
          state={out.state === 'failed' ? 'failed' : 'working'}
          stage={out.stage}
          now={written ? NEWER_NOTES : null}
          canLeave={followed}
          reason={out.error}
          retry={canWrite && out.can_try_again && out.id ? <TryAgain id={out.id} /> : undefined}
        />
      ) : null}
      {written && out.state !== 'failed' ? (
        canWrite ? (
          <EmailToChange key={written.id} draft={written} />
        ) : (
          <EmailToRead draft={written} />
        )
      ) : null}
      <p role="status" className="sr-only">
        {waited && out.state === 'ready' ? IT_IS_HERE : ''}
      </p>
    </div>
  )
}

export interface ThankYouEmailProps {
  /** The meeting: HubSpot's id, or the id of a booking made in Contour. */
  of: ThankYouOf
  companyName: string | null | undefined
  /** The heading's level on its page. */
  level: 2 | 3
  /** Its place on the page, so nothing of it is there while there is no email. */
  className?: string
}

/** The thank-you email of one meeting, as a part with its own heading. */
export function ThankYouEmail({ of, companyName, level, className }: ThankYouEmailProps) {
  const headingId = useId()
  const read = useThankYou(of, { enabled: useCan('companies.meetings') })
  const Heading = `h${level}` as const
  if (read.data) {
    return read.data.state === 'none' ? null : (
      <section aria-labelledby={headingId} className={cn('flex flex-col gap-2', className)}>
        <Heading id={headingId} className="text-ui font-semibold text-foreground">
          {THANK_YOU}
        </Heading>
        <ThankYouDraft out={read.data} companyName={companyName} />
      </section>
    )
  }
  // An answer that says no (a tick taken away) has nothing to try again.
  if (read.error && problemKind(read.error) !== 'answer') {
    return (
      <p
        data-slot="thank-you-failed"
        className={cn(
          'flex flex-wrap items-center gap-x-2 text-ui text-muted-foreground',
          className,
        )}
      >
        {LOAD_FAILED}
        <Button
          type="button"
          variant="link"
          size="sm"
          className="px-0"
          onClick={() => void read.refetch()}
        >
          {TRY_AGAIN}
        </Button>
      </p>
    )
  }
  return null
}
