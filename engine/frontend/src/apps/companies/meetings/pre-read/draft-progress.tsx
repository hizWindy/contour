/**
 * The pre-read while AI drafts it (PLAN-V18 T2-4), as the shared "AI is working" piece (PLAN-V31
 * T2-3): "Writing the pre-read for Northwind", the draft's three steps ("Reading HubSpot",
 * "Writing the summaries" and "Ready for you to check"), the usual time and that you can leave.
 * Under it, that the rep checks it before anyone gets it.
 *
 * - **Each step fills on its real trigger, never on a timer:** the server's `stage` (`draftStage`).
 *   The page asks the server every 2 seconds while it drafts (`useMeetingForm`), and each answer
 *   moves the trail on.
 * - **When it is ready** the piece stays, finished, while the page is open, so the rep sees the
 *   last step fill. A pre-read that opens ready shows none: there was nothing to watch.
 * - **A failed draft stops the trail at its step,** with the reason in the server's plain words
 *   and "Try again" (the redraft, with what it costs). The summaries under it can still be written
 *   by hand.
 *
 * It is the third place that says AI drafts the pre-read, after New pre-read and "Draft it".
 */
import { RefreshCw } from 'lucide-react'
import { useId } from 'react'
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import { isStillDrafting, useRedraftMeetingForm } from '@/api/hooks/meetings'
import type { MeetingFormOut } from '@/api/types'
import { useCanWrite } from '@/auth/can'
import { AiWorking, aiTask, aiTitle, type AiWorkState } from '@/components/ai-working'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { draftStage } from './rules'
import { CHECK_BEFORE_SENDING, failedReason, redraftHint, TRY_AGAIN, withEstimate } from './words'

export function DraftProgress({ form, className }: { form: MeetingFormOut; className?: string }) {
  const canWrite = useCanWrite('companies.meetings')
  const hintId = useId()
  const redraft = useRedraftMeetingForm(form.id)
  const state: AiWorkState =
    form.status === 'failed' ? 'failed' : form.status === 'drafting' ? 'working' : 'done'
  const task = aiTask('pre_read', form.meeting.company_name)
  // "We'll tell you when it's done" only when the top bar follows it: a pre-read the person asked
  // for, not the morning job's.
  const followed = useAiWorkFollows('pre_read', form.id)

  // Try again is the redraft, with what one costs and what the drafts have cost so far.
  const retry = canWrite ? (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="touch:h-11"
        disabled={redraft.isPending}
        aria-describedby={hintId}
        onClick={() => {
          redraft.mutate(undefined, {
            onError: (error) => {
              if (!isStillDrafting(error)) toastProblem(error)
            },
          })
        }}
      >
        <RefreshCw aria-hidden="true" />
        {withEstimate(TRY_AGAIN)}
      </Button>
      <p id={hintId} className="text-caption text-muted-foreground">
        {redraftHint(form.cost_usd)}
      </p>
    </>
  ) : undefined

  return (
    <section
      aria-label={aiTitle(state, task.verb, task.subject)}
      data-slot="draft-progress"
      className={cn('flex flex-col gap-3', className)}
    >
      <AiWorking
        {...task}
        state={state}
        stage={draftStage(form)}
        usualSeconds={form.usual_seconds}
        canLeave={followed}
        reason={state === 'failed' ? failedReason(form.error) : null}
        retry={retry}
      />
      {state === 'failed' ? null : (
        <p className="pl-7 text-caption text-pretty text-muted-foreground">
          {CHECK_BEFORE_SENDING}
        </p>
      )}
    </section>
  )
}
