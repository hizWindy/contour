/**
 * The fields the calls can fill (PLAN-V29 choice 34): each with the field, the new value and the
 * call it comes from. "Update HubSpot" opens one dialog (`hold-dialog.tsx`): the preview, with
 * each field as HubSpot has the deal now; then the 5-second hold with Undo; then the write. Only
 * an empty field is filled, once, and a field filled in HubSpot since the preview is held. Once
 * sent, each field says what happened, as our log has it (`DealOut.fills`), on every later visit.
 *
 * Until updating deals is on (the key's deals write scope and HubSpot writing), the preview says
 * so in the server's words ("Updating deals isn't on yet. Ask your Platform admin.") and offers
 * Copy instead. A Viewer sees the fields, and no button.
 */
import {
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CirclePause,
  CircleX,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { usePreviewDealFills, useSendDealFills } from '@/api/hooks/deals'
import type { DealFillLine, DealFillOut, DealReviewOut, ReviewFill } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { SourceLink } from '@/components/source-link'
import { Button } from '@/components/ui/button'
import { focusIfThere } from '@/lib/focus'
import { formatDate } from '@/lib/format'
import { HOLD_MS } from '@/lib/hold'
import { cn } from '@/lib/utils'
import { CopyButton } from './copy-button'
import { HoldDialog, type SendPhase } from './hold-dialog'
import { useDialogHold } from './use-hold'
import { UPDATE_HUBSPOT, updatingIn } from './words'

type FillState = DealFillLine['state']

/** What happens to each field, in plain words, and its mark. */
const STATE_META: Record<FillState, { words: string; icon: LucideIcon; done?: boolean }> = {
  new: { words: 'Will be filled', icon: CircleDashed },
  kept: { words: 'Kept: HubSpot has a value', icon: CircleMinus },
  refused: { words: "Can't be written", icon: CircleX },
  unchecked: { words: 'Not checked with HubSpot', icon: CircleDashed },
  written: { words: 'Written to HubSpot', icon: CircleCheck, done: true },
  held: { words: 'Held: filled in HubSpot since the preview', icon: CirclePause },
  failed: { words: "HubSpot didn't take it", icon: CircleX },
}

function stateWords(line: DealFillLine): string {
  const words = STATE_META[line.state].words
  return line.reason && line.state !== 'new' ? `${words}: ${line.reason}` : words
}

/** What happens, or happened, to one field: its mark and its words. */
function FillMark({ line }: { line: DealFillLine }) {
  const meta = STATE_META[line.state]
  const Icon = meta.icon
  return (
    <span
      className={cn(
        'flex items-center gap-1.5 text-caption',
        meta.done ? 'text-pass-ink' : 'text-muted-foreground',
      )}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {stateWords(line)}
    </span>
  )
}

/**
 * Where a value comes from: "From the call on 12 Nov 2026", with the call's link in HubSpot. No
 * link for someone with no HubSpot user, who has no HubSpot login (PLAN-V23 T3-4).
 */
function FromCall({ fill }: { fill: Pick<ReviewFill, 'called_on' | 'call_url' | 'source'> }) {
  const opens = useOpensHubSpot()
  const call = fill.called_on ? `the call on ${formatDate(fill.called_on)}` : 'a call'
  return (
    <span className="flex flex-wrap items-center gap-x-1 text-caption text-muted-foreground">
      From{' '}
      {fill.call_url && opens ? (
        <SourceLink href={fill.call_url} label={call} />
      ) : (
        <span>{call}</span>
      )}
    </span>
  )
}

/** The fields as text, for Copy while updating deals isn't on. */
function fillsText(fills: readonly Pick<ReviewFill, 'label' | 'value'>[]): string {
  return fills.map((fill) => `${fill.label}: ${fill.value}`).join('\n')
}

function FillsDialog({
  open,
  onOpenChange,
  dealId,
  reviewId,
  holdMs,
  focusBack,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  dealId: string
  reviewId: string
  holdMs: number
  /** As it closes: the focus back on Update HubSpot. */
  focusBack: () => boolean
}) {
  const preview = usePreviewDealFills(dealId)
  const send = useSendDealFills(dealId)
  const hold = useDialogHold(holdMs)
  const opens = useOpensHubSpot()
  const { mutate: askPreview } = preview
  // The preview, each time the dialog opens (it is drawn again for each open).
  useEffect(() => {
    if (open) askPreview({ reviewId })
  }, [open, askPreview, reviewId])

  const data = send.data ?? preview.data
  const phase: SendPhase = send.data
    ? 'done'
    : send.isPending
      ? 'sending'
      : hold.holding
        ? 'hold'
        : 'preview'
  const writeId = preview.data?.write_id ?? null
  const fresh = (preview.data?.fills ?? []).some((line) => line.state === 'new')
  const waiting = data && !data.can_write ? data.waiting_for : null
  const canSend = Boolean(preview.data?.can_write) && writeId !== null && fresh
  const written = (send.data?.fills ?? []).filter((line) => line.state === 'written').length
  const summary = send.data
    ? (send.data.detail ?? (written > 0 ? 'HubSpot is updated.' : 'Nothing was written.'))
    : ''

  return (
    <HoldDialog
      open={open}
      onOpenChange={onOpenChange}
      slot="fills"
      title={
        phase === 'done'
          ? written > 0
            ? 'HubSpot is updated'
            : 'Nothing written to HubSpot'
          : 'Update HubSpot?'
      }
      description={
        preview.isPending
          ? 'Reading HubSpot. Nothing is written yet.'
          : phase === 'done'
            ? 'Each field shows what happened.'
            : 'Only empty fields are filled, and only once. Nothing is written until you send.'
      }
      phase={phase}
      hold={hold}
      ms={holdMs}
      holdWords={updatingIn}
      confirm={UPDATE_HUBSPOT}
      canSend={canSend && phase === 'preview'}
      offReason={waiting ? 'fills-waiting' : data && !fresh ? 'fills-none' : undefined}
      onSend={() => {
        if (writeId) send.mutate({ writeId })
      }}
      summary={summary}
      focusBack={focusBack}
    >
      {preview.isPending ? (
        <Pending label="Reading HubSpot.">
          <SkeletonLines count={3} />
        </Pending>
      ) : null}
      {preview.error ? (
        <ErrorState
          error={preview.error}
          context="The fields couldn't be checked. Nothing was written."
          onRetry={() => {
            askPreview({ reviewId })
          }}
        />
      ) : null}
      {data && !preview.isPending ? (
        <ul aria-label="The fields" className="flex flex-col divide-y rounded-md border text-ui">
          {data.fills.map((line) => (
            <li key={line.field} className="flex flex-col gap-1 px-3 py-2">
              <span>
                <span className="font-semibold">{line.label}:</span> {line.value}
              </span>
              <FromCall fill={line} />
              <FillMark line={line} />
            </li>
          ))}
        </ul>
      ) : null}
      {waiting && phase !== 'done' && data ? (
        <div id="fills-waiting" className="flex flex-col gap-2 rounded-md border px-3 py-2 text-ui">
          <p className="font-semibold">{waiting}</p>
          <p className="text-muted-foreground">
            Until then, copy the fields into HubSpot yourself.
          </p>
          <div>
            <CopyButton text={fillsText(data.fills)} label="Copy the fields" />
          </div>
        </div>
      ) : null}
      {!waiting && data && !fresh && phase === 'preview' ? (
        <p id="fills-none" className="text-ui text-muted-foreground">
          Nothing to fill: each field above says why.
        </p>
      ) : null}
      {send.error ? (
        <ErrorState
          error={send.error}
          context="Nothing was written."
          onRetry={() => askPreview({ reviewId })}
          retryLabel="Check again"
        />
      ) : null}
      {send.data?.hubspot_url && opens ? (
        <p>
          <SourceLink href={send.data.hubspot_url} label="The deal in HubSpot" />
        </p>
      ) : null}
    </HoldDialog>
  )
}

/** What our log says happened to each field once sent: written, held, failed. */
const SHOWN_AFTER: readonly FillState[] = ['written', 'held', 'failed', 'kept', 'refused']

export function FillsPart({
  dealId,
  review,
  log,
  canUpdate,
  holdMs = HOLD_MS,
}: {
  dealId: string
  review: DealReviewOut
  /** The review's fills as our log has them (`DealOut.fills`), once sent. */
  log: DealFillOut | null
  /** Not a Viewer: Update HubSpot shows. */
  canUpdate: boolean
  holdMs?: number
}) {
  const [open, setOpen] = useState(false)
  // Each open draws the dialog again, so it previews again and keeps nothing from the last one.
  const [run, setRun] = useState(0)
  // Update HubSpot: the focus comes back to it as the dialog closes (WCAG 2.4.3).
  const opener = useRef<HTMLButtonElement>(null)
  const fills = review.review?.fills ?? []
  const sent = new Map(
    (log && log.review_id === review.id && log.status !== 'previewed' ? log.fills : [])
      .filter((line) => SHOWN_AFTER.includes(line.state))
      .map((line) => [line.field, line]),
  )
  if (fills.length === 0) return null
  return (
    <section aria-labelledby="deal-fills" className="flex flex-col gap-2">
      <h3 id="deal-fills" className="text-ui font-semibold">
        Fields the calls can fill
      </h3>
      <ul className="flex flex-col gap-2">
        {fills.map((fill) => {
          const done = sent.get(fill.field)
          return (
            <li key={fill.field} className="flex flex-col gap-0.5">
              <span>
                <span className="font-semibold">{fill.label}:</span> {fill.value}
              </span>
              <FromCall fill={fill} />
              {done ? <FillMark line={done} /> : null}
            </li>
          )
        })}
      </ul>
      {canUpdate ? (
        <div>
          <Button
            ref={opener}
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            onClick={() => {
              setRun((now) => now + 1)
              setOpen(true)
            }}
          >
            {UPDATE_HUBSPOT}
          </Button>
        </div>
      ) : null}
      <FillsDialog
        key={run}
        open={open}
        onOpenChange={setOpen}
        dealId={dealId}
        reviewId={review.id}
        holdMs={holdMs}
        focusBack={() => focusIfThere(opener.current)}
      />
    </section>
  )
}
