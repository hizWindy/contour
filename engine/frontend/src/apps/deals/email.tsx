/**
 * The review's suggested email (PLAN-V29 choice 35): a subject and 3 to 5 lines, each with its
 * sources. It shows as text with Copy. Contour sends no email itself.
 *
 * "Make it a task" adds it as one HubSpot email task, due today, on the deal's company and linked
 * to the deal, through Today's task route. The same way as every send here (`hold-dialog.tsx`):
 * the task's preview, the 5-second hold with Undo, then the send. One Idempotency-Key covers the
 * preview and the send, so a double press adds one task. A Viewer sees the email, and no button.
 */
import { ListTodo } from 'lucide-react'
import { useEffect, useState } from 'react'
import { newIdempotencyKey } from '@/api/client'
import { useAddDealTask, usePreviewDealTask } from '@/api/hooks/deals'
import type { AssistantTaskIn, DealRow, ReviewEmail } from '@/api/types'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { SourceLink } from '@/components/source-link'
import { Button } from '@/components/ui/button'
import { HOLD_MS } from '@/lib/hold'
import { CopyButton } from './copy-button'
import { HoldDialog, type SendPhase } from './hold-dialog'
import { emailText, taskBodyOf, type SourceMap } from './review-data'
import { Sourced } from './sources'
import { useDialogHold } from './use-hold'
import { addingIn, MAKE_TASK } from './words'

function TaskDialog({
  open,
  onOpenChange,
  body,
  holdMs,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  body: AssistantTaskIn
  holdMs: number
}) {
  // One key for this open's preview and send: a double press, or a retry, adds one task.
  const [key] = useState(newIdempotencyKey)
  const preview = usePreviewDealTask()
  const add = useAddDealTask()
  const hold = useDialogHold(holdMs)
  const { mutate: askPreview } = preview
  useEffect(() => {
    if (open) askPreview({ body, key })
  }, [open, askPreview, body, key])

  const write = add.data ?? preview.data
  const phase: SendPhase = add.data
    ? 'done'
    : add.isPending
      ? 'sending'
      : hold.holding
        ? 'hold'
        : 'preview'
  const waiting = preview.data && !preview.data.can_write ? preview.data.waiting_for : null
  const added = add.data?.status === 'done'
  const failedStep = add.data?.steps.find((step) => step.status !== 'done')
  const summary = add.data
    ? added
      ? 'The task is in HubSpot.'
      : `The task wasn't added${failedStep?.detail ? `: ${failedStep.detail}` : '.'}`
    : ''

  return (
    <HoldDialog
      open={open}
      onOpenChange={onOpenChange}
      slot="task"
      title={
        phase === 'done' ? (added ? 'Task added' : 'No task added') : 'Add this task in HubSpot?'
      }
      description={
        preview.isPending
          ? 'Checking HubSpot. Nothing is added yet.'
          : 'An email task for you, due today, on the company and this deal.'
      }
      phase={phase}
      hold={hold}
      ms={holdMs}
      holdWords={addingIn}
      confirm="Add the task"
      canSend={Boolean(preview.data?.can_write) && phase === 'preview'}
      offReason={waiting ? 'task-waiting' : undefined}
      onSend={() => {
        add.mutate({ body, key })
      }}
      summary={summary}
    >
      {preview.isPending ? (
        <Pending label="Checking HubSpot.">
          <SkeletonLines count={2} />
        </Pending>
      ) : null}
      {preview.error ? (
        <ErrorState
          error={preview.error}
          context="The task couldn't be checked. Nothing was added."
          onRetry={() => {
            askPreview({ body, key })
          }}
        />
      ) : null}
      {write && !preview.isPending ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-ui">
          <dt className="text-muted-foreground">Task</dt>
          <dd className="min-w-0 break-words">{body.subject}</dd>
          <dt className="text-muted-foreground">Company</dt>
          <dd className="min-w-0 break-words">{write.plan.company_name}</dd>
          {(write.plan.tasks ?? []).map((line) => (
            <div key={line} className="contents">
              <dt className="text-muted-foreground">In HubSpot</dt>
              <dd className="min-w-0 break-words">{line}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {(write?.plan.warnings ?? []).map((warning) => (
        <p key={warning} className="text-ui text-muted-foreground">
          {warning}
        </p>
      ))}
      {waiting && phase !== 'done' ? (
        <div id="task-waiting" className="flex flex-col gap-2 rounded-md border px-3 py-2 text-ui">
          <p className="font-semibold">{waiting}</p>
          <p className="text-muted-foreground">Until then, copy the email into HubSpot yourself.</p>
          <div>
            <CopyButton text={`${body.subject}\n\n${body.body}`} label="Copy the email" />
          </div>
        </div>
      ) : null}
      {add.error ? (
        <ErrorState
          error={add.error}
          context="Nothing was added."
          onRetry={() => askPreview({ body, key })}
          retryLabel="Check again"
        />
      ) : null}
      {add.data?.hubspot_url ? (
        <p>
          <SourceLink href={add.data.hubspot_url} label="The task in HubSpot" />
        </p>
      ) : null}
    </HoldDialog>
  )
}

export function EmailPart({
  deal,
  email,
  sources,
  canTask,
  holdMs = HOLD_MS,
}: {
  deal: DealRow
  email: ReviewEmail
  sources: SourceMap
  /** Not a Viewer: Make it a task shows. */
  canTask: boolean
  holdMs?: number
}) {
  const [open, setOpen] = useState(false)
  const [run, setRun] = useState(0)
  const [body, setBody] = useState<AssistantTaskIn | null>(null)
  return (
    <section aria-labelledby="deal-email" className="flex flex-col gap-2">
      <h3 id="deal-email" className="text-ui font-semibold">
        Suggested email
      </h3>
      <div className="flex flex-col gap-2 rounded-md border bg-card px-3 py-2">
        <p>
          <span className="text-muted-foreground">Subject: </span>
          <Sourced text={email.subject} ids={email.subject_sources} sources={sources} />
        </p>
        {email.lines.map((line, index) => (
          <p key={`${String(index)}-${line.text}`}>
            <Sourced text={line.text} ids={line.sources} sources={sources} />
          </p>
        ))}
      </div>
      <p className="text-caption text-muted-foreground">
        Contour sends no email itself. Copy it, or make it a task in HubSpot.
      </p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={emailText(email)} label="Copy the email" />
        {canTask ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setBody(taskBodyOf(deal, email))
              setRun((now) => now + 1)
              setOpen(true)
            }}
          >
            <ListTodo aria-hidden="true" />
            {MAKE_TASK}
          </Button>
        ) : null}
      </div>
      {body ? (
        <TaskDialog key={run} open={open} onOpenChange={setOpen} body={body} holdMs={holdMs} />
      ) : null}
    </section>
  )
}
