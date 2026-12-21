/**
 * "Make it a task" for a deal (PLAN-V29 choices 35 and 37): one HubSpot task, due today, on the
 * deal's company and linked to the deal, through Today's task route. The deal page sends its
 * review's email as an email task; Today's Deals part sends a deal's one action as a call or a
 * to-do. The same way as every send here (`hold-dialog.tsx`): the task's preview, the 5-second
 * hold with Undo, then the send. One Idempotency-Key covers this open's preview and send, so a
 * double press adds one task.
 *
 * Until HubSpot can be written, the preview says so in the server's words and offers Copy. The
 * default export, so Today can load it the first time it is asked for.
 *
 * **Send to {owner}** (`GapsTaskDialog`, PLAN-V40 T3-2, choice 18) goes the same way: one task for
 * the deal's owner with every gap, in the server's words (the website sends none). Its check shows
 * the task as it will be sent, its text too, and keeps it in view through the hold. Each check
 * takes a new Idempotency-Key and its send the same one, so a double press adds one task.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { newIdempotencyKey } from '@/api/client'
import {
  refreshDeal,
  useAddDealTask,
  usePreviewDealGaps,
  usePreviewDealTask,
  useSendDealGaps,
} from '@/api/hooks/deals'
import type { AssistantTaskIn } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { CopyButton } from '@/components/copy-button'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { SourceLink } from '@/components/source-link'
import { formatDate } from '@/lib/format'
import { HOLD_MS } from '@/lib/hold'
import { HoldDialog, type SendPhase } from './hold-dialog'
import { useDialogHold } from './use-hold'
import { addingIn } from './words'
import { ownerFirstName, sendingToIn, sendToWords } from './page-words'

/** What the task is, in the dialog's line: "An email task for you, due today, ...". */
const KIND_LINE: Readonly<Record<AssistantTaskIn['kind'], string>> = {
  email: 'An email task',
  call: 'A call task',
  todo: 'A to-do',
}

export interface TaskDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  body: AssistantTaskIn
  holdMs?: number
  /** As it closes: the focus back on the button that opened it (it has no trigger of its own). */
  focusBack?: () => boolean
}

export default function TaskDialog({
  open,
  onOpenChange,
  body,
  holdMs = HOLD_MS,
  focusBack,
}: TaskDialogProps) {
  // One key for this open's preview and send: a double press, or a retry, adds one task.
  const [key] = useState(newIdempotencyKey)
  const preview = usePreviewDealTask()
  const add = useAddDealTask()
  const hold = useDialogHold(holdMs)
  const opens = useOpensHubSpot()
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
  const email = body.kind === 'email'
  const copyText = [body.subject, body.body].filter((part) => part.trim() !== '').join('\n\n')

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
          : `${KIND_LINE[body.kind]} for you, due today, on the company and this deal.`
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
      focusBack={focusBack}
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
          <p className="text-muted-foreground">
            {email
              ? 'Until then, copy the email into HubSpot yourself.'
              : 'Until then, copy the task into HubSpot yourself.'}
          </p>
          <div>
            <CopyButton text={copyText} label={email ? 'Copy the email' : 'Copy the task'} />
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
      {add.data?.hubspot_url && opens ? (
        <p>
          <SourceLink href={add.data.hubspot_url} label="The task in HubSpot" />
        </p>
      ) : null}
    </HoldDialog>
  )
}

/** Refusals of the send that HubSpot's state answers: the list can still be copied in by hand. */
const COPY_AFTER = new Set(['hubspot_writing_off', 'owner_not_active'])

export interface GapsTaskDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  dealId: string
  /** The deal's owner, as the page has them: "Send to Priya". */
  owner: string | null | undefined
  holdMs?: number
  /** As it closes: the focus back on Send to {owner} (it has no trigger of its own). */
  focusBack?: () => boolean
}

/**
 * Send to {owner} (choice 18): the check, the 5-second hold with Undo, then one send. A refusal
 * says what happened in the server's own words, then one thing to do: check again (a new check,
 * with a new key: the list may have changed, `gaps_changed`), try the same send again while it is
 * on its way (`task_sending`), or copy the list while HubSpot can't take it.
 */
export function GapsTaskDialog({
  open,
  onOpenChange,
  dealId,
  owner,
  holdMs = HOLD_MS,
  focusBack,
}: GapsTaskDialogProps) {
  const client = useQueryClient()
  // One key for each check and the send after it: a double press, or the same send tried again,
  // adds one task. A new check takes a new key.
  const [key, setKey] = useState(newIdempotencyKey)
  const preview = usePreviewDealGaps(dealId)
  const send = useSendDealGaps(dealId)
  const hold = useDialogHold(holdMs)
  const opens = useOpensHubSpot()
  const { mutate: askPreview } = preview
  useEffect(() => {
    if (open) askPreview({ key })
  }, [open, askPreview, key])

  // HubSpot is up to date now: the page reads the deal again, and its line says so.
  const fixed = preview.error?.code === 'nothing_to_fix' || send.error?.code === 'nothing_to_fix'
  useEffect(() => {
    if (fixed) refreshDeal(client, dealId)
  }, [fixed, client, dealId])

  const checkAgain = (): void => {
    send.reset()
    setKey(newIdempotencyKey())
  }
  const checked = preview.isPending ? undefined : preview.data
  const task = checked?.task
  const name = ownerFirstName(owner)
  const phase: SendPhase = send.data
    ? 'done'
    : send.isPending
      ? 'sending'
      : hold.holding
        ? 'hold'
        : 'preview'
  const waiting = task && !task.can_write ? task.waiting_for : null
  const canSend = Boolean(task?.can_write) && Boolean(checked?.write) && !send.error
  const added = send.data?.status === 'done'
  const failedStep = send.data?.steps.find((step) => step.status !== 'done')
  const summary = send.data
    ? added
      ? `The task is in HubSpot, for ${task?.owner ?? name}.`
      : `The task wasn't added${failedStep?.detail ? `: ${failedStep.detail}` : '.'}`
    : ''
  const copyText = task ? `${task.subject}\n\n${task.body}` : ''
  const sendCode = send.error?.code ?? null

  return (
    <HoldDialog
      open={open}
      onOpenChange={onOpenChange}
      slot="gaps"
      title={
        phase === 'done'
          ? added
            ? `Sent to ${name}`
            : 'No task sent'
          : `Send this task to ${name}?`
      }
      description={
        preview.isPending
          ? 'Checking HubSpot. Nothing is sent yet.'
          : task
            ? `A HubSpot task for ${task.owner}, due ${formatDate(task.due)}, on this deal and its company.`
            : 'Nothing is sent until you press send.'
      }
      phase={phase}
      hold={hold}
      ms={holdMs}
      holdWords={sendingToIn(owner)}
      confirm={sendToWords(owner)}
      canSend={canSend && phase === 'preview'}
      offReason={waiting ? 'gaps-waiting' : undefined}
      onSend={() => {
        send.mutate({ key })
      }}
      summary={summary}
      focusBack={focusBack}
    >
      {preview.isPending ? (
        <Pending label="Checking HubSpot.">
          <SkeletonLines count={3} />
        </Pending>
      ) : null}
      {preview.error ? (
        <ErrorState
          error={preview.error}
          context="The list couldn't be checked. Nothing was sent."
          onRetry={checkAgain}
        />
      ) : null}
      {task ? (
        <>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-ui">
            <dt className="text-muted-foreground">Task</dt>
            <dd className="min-w-0 break-words">{task.subject}</dd>
            <dt className="text-muted-foreground">For</dt>
            <dd className="min-w-0 break-words">{task.owner}</dd>
            {(checked?.write?.plan.tasks ?? []).map((line) => (
              <div key={line} className="contents">
                <dt className="text-muted-foreground">In HubSpot</dt>
                <dd className="min-w-0 break-words">{line}</dd>
              </div>
            ))}
          </dl>
          {/* The task's own text, as it will be sent: plain text, its lines kept (T2-5). */}
          <p
            data-slot="gaps-task-body"
            className="rounded-md border px-3 py-2 text-ui break-words whitespace-pre-wrap"
          >
            {task.body}
          </p>
        </>
      ) : null}
      {(checked?.write?.plan.warnings ?? []).map((warning) => (
        <p key={warning} className="text-ui text-muted-foreground">
          {warning}
        </p>
      ))}
      {waiting && phase !== 'done' ? (
        <div id="gaps-waiting" className="flex flex-col gap-2 rounded-md border px-3 py-2 text-ui">
          <p className="font-semibold">{waiting}</p>
          <p className="text-muted-foreground">Until then, copy the list into HubSpot yourself.</p>
          <div>
            <CopyButton text={copyText} label="Copy the list" />
          </div>
        </div>
      ) : null}
      {send.error ? (
        <ErrorState
          error={send.error}
          context="Nothing was sent."
          onRetry={
            sendCode === 'task_sending'
              ? () => {
                  send.mutate({ key })
                }
              : checkAgain
          }
          retryLabel={sendCode === 'task_sending' ? 'Try again' : 'Check again'}
        />
      ) : null}
      {sendCode && COPY_AFTER.has(sendCode) && task && !waiting ? (
        <div>
          <CopyButton text={copyText} label="Copy the list" />
        </div>
      ) : null}
      {send.data?.hubspot_url && opens ? (
        <p>
          <SourceLink href={send.data.hubspot_url} label="The task in HubSpot" />
        </p>
      ) : null}
    </HoldDialog>
  )
}
