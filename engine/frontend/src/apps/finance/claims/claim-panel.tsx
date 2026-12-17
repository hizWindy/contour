/**
 * One claim's panel (PLAN-V35 T2-3, choices 12 to 17), on My claims and on Claims to approve: a
 * side panel beside the list on a laptop, and a sheet from the bottom on a phone (`shell.tsx`).
 * The page keeps the open claim in the address (`?claim=<id>`), so a link opens it.
 *
 * Top to bottom, what needs the reader first:
 * - **A sent-back claim** opens on the approver's note, and says that saving sends it again.
 * - **The amount and the step,** with the step's meaning in one line, and the flags in words.
 * - **The buttons the server allows** (`actions`), and no others. My own claim, while it is Sent or
 *   Sent back: Change (the form takes the panel's place) and Withdraw, which asks first, as it
 *   can't be undone. An approver: Approve, Send back, Undo approve and Mark paid.
 * - **Nobody decides their own claim:** on the approver's page my own claim says so, with no
 *   buttons. A Viewer with the tick gets none either (the server sends no actions).
 * - **The facts,** then **the receipt:** a photo shows as a picture and a PDF as a link, both
 *   through the receipt's own route (`receiptHref`), never an address built from text. On my own
 *   claim it can be swapped or removed while the claim can change; removing asks first.
 * - **Every state:** what the list already shows at once, a still skeleton, a failure in plain
 *   words with Try again, and "That claim isn't open to you" for a claim that is someone else's or
 *   gone.
 */
import { FileText, Lock } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ApiProblem } from '@/api/client'
import {
  seenOf,
  useClaim,
  useClaimForm,
  usePutReceipt,
  useRemoveReceipt,
  useWithdrawClaim,
  type Claim,
  type ClaimFormInfo,
  type ClaimSeen,
} from '@/api/hooks/finance'
import { useBackStep } from '@/components/bottom-sheet/back-step'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { PanelFrame } from '@/components/panel-frame'
import { Pending, SkeletonLines } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/lib/format'
import { changeDetail, toastProblem } from '@/lib/problems'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import {
  APPROVE,
  CATEGORY_LABEL,
  CHANGE,
  CHANGE_CLAIM,
  CHOOSE_FILE,
  CLAIM_FAILED,
  CLAIM_GONE_NEXT,
  CLAIM_GONE_TITLE,
  CLAIM_TITLE,
  CLAIM_WITHDRAWN,
  DAY_FACT,
  DECIDED_APPROVED,
  DECIDED_SENT_BACK,
  decidedWords,
  GST_LABEL,
  JOB_LABEL,
  KEEP,
  LOADING_CLAIM,
  MARK_PAID,
  NEW_TAB,
  NO_RECEIPT,
  NOTE_FACT,
  OPEN_RECEIPT,
  OPEN_RECEIPT_PDF,
  OWN_CLAIM,
  PAID_LABEL,
  PERSON_LABEL,
  RECEIPT,
  RECEIPT_ALT,
  RECEIPT_FAILED,
  RECEIPT_READING,
  RECEIPT_REMOVED,
  RECEIPT_SAVED,
  RECEIPT_CHANGE_SENDS_AGAIN,
  REMOVE_RECEIPT,
  REMOVE_RECEIPT_BODY,
  REMOVE_RECEIPT_TITLE,
  SEND_BACK,
  SENT_LABEL,
  STATUS_MEANING,
  SWAP_RECEIPT,
  UNDO_APPROVE,
  waitingWords,
  WITHDRAW,
  WITHDRAW_BODY,
  WITHDRAW_TITLE,
  WITHDRAW_YES,
} from '../words'
import { EditClaimForm, SentBackNote } from './form'
import { ClaimFlags, ClaimStatusBadge } from './marks'
import { receiptHref, sizeWords } from './receipt'
import { ReceiptPick } from './receipt-field'
import { useReadyReceipt } from './use-ready-receipt'

/**
 * An approver's button while a change is on its way: dimmed and marked as off, but still able to
 * hold the keyboard's focus (a `disabled` button drops it to the top of the page). The page
 * ignores a press meanwhile.
 */
const WAITS = 'aria-disabled:opacity-50'

/**
 * A question asked over a claim's panel ("Withdraw this claim?"). On a phone the claim is in a
 * sheet with its own step in the browser's history, so Back would close the sheet under the
 * question, and the question with it. The question gets a step of its own while it is open: Back
 * closes only the question, and the claim stays.
 */
function useQuestion(): [boolean, (open: boolean) => void] {
  const [asking, setAsking] = useState(false)
  const onPhone = useMediaQuery(PHONE)
  useBackStep(asking && onPhone, () => {
    setAsking(false)
  })
  return [asking, setAsking]
}

/**
 * What an approver's page gives the panel: its changes, and the two questions it asks. Each takes
 * the claim as the panel shows it, so its change mark goes with the decision.
 */
export interface PanelDecide {
  busy: boolean
  approve: (claims: readonly ClaimSeen[]) => void
  undo: (claims: readonly ClaimSeen[]) => void
  askSendBack: (claim: Claim) => void
  askPay: (claim: Claim) => void
}

export interface ClaimPanelProps {
  /** The claim to show, or null while the panel is shut. Keep the panel drawn while it is shut. */
  claimId: string | null
  /** The claim as the list shows it, drawn at once while it is read again. */
  known?: Claim | undefined
  /** `mine`: My claims. `approver`: Claims to approve, with `decide`. */
  view: 'mine' | 'approver'
  decide?: PanelDecide
  onClose: () => void
  returnFocus?: () => HTMLElement | null
}

/** True for a claim that is someone else's, or gone: the server says 403 or 404. */
function isGone(error: unknown): boolean {
  return error instanceof ApiProblem && (error.status === 403 || error.status === 404)
}

export function ClaimPanel({
  claimId,
  known,
  view,
  decide,
  onClose,
  returnFocus,
}: ClaimPanelProps) {
  const claim = useClaim(claimId, known)
  const shown = claim.data && claim.data.id === claimId ? claim.data : null
  return (
    <PanelFrame
      open={claimId !== null}
      onClose={onClose}
      title={shown ? shown.what_for : CLAIM_TITLE}
      {...(shown && view === 'approver' ? { description: shown.person.name } : {})}
      beside
      slot="claim-panel"
      {...(returnFocus ? { returnFocus } : {})}
    >
      {claimId === null ? null : shown ? (
        <ClaimBody key={shown.id} claim={shown} view={view} decide={decide} />
      ) : claim.isError ? (
        isGone(claim.error) ? (
          <EmptyState icon={Lock} title={CLAIM_GONE_TITLE} description={CLAIM_GONE_NEXT} />
        ) : (
          <ErrorState
            error={claim.error}
            context={CLAIM_FAILED}
            onRetry={() => {
              void claim.refetch()
            }}
          />
        )
      ) : (
        <Pending label={LOADING_CLAIM} className="flex flex-col gap-5">
          <div className="flex flex-col gap-5">
            <Skeleton className="h-9 w-40" />
            <SkeletonLines count={5} />
            <Skeleton className="h-40 w-full" />
          </div>
        </Pending>
      )}
    </PanelFrame>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
      <dt className="text-ui text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-ui break-words text-foreground">{children}</dd>
    </div>
  )
}

function ClaimBody({
  claim,
  view,
  decide,
}: {
  claim: Claim
  view: 'mine' | 'approver'
  decide: PanelDecide | undefined
}) {
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useQuestion()
  const withdraw = useWithdrawClaim()
  // The form's lists, only once Change is near: my own claim that can still change.
  const mine = view === 'mine' && claim.mine
  const canEdit = mine && claim.actions.includes('edit')
  const canWithdraw = mine && claim.actions.includes('withdraw')
  const info = useClaimForm(canEdit)

  if (editing && canEdit && info.data) {
    return (
      <div className="flex flex-col gap-4">
        <h3 className="text-section font-semibold text-foreground">{CHANGE_CLAIM}</h3>
        <EditClaimForm
          claim={claim}
          info={info.data}
          onDone={() => {
            setEditing(false)
          }}
          onCancel={() => {
            setEditing(false)
          }}
        />
      </div>
    )
  }

  const own = view === 'approver' && claim.mine
  const acts = view === 'approver' && !claim.mine && decide ? claim.actions : []
  const sentBack = claim.status === 'sent_back'
  return (
    <div className="flex flex-col gap-5" data-slot="claim" data-status={claim.status}>
      {mine ? <SentBackNote claim={claim} /> : <SentBackNote claim={claim} reader />}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Money
            value={claim.amount}
            currency="AUD"
            className="text-display font-semibold text-foreground"
          />
          <ClaimStatusBadge claim={claim} />
        </div>
        {mine ? (
          <p className="text-ui text-muted-foreground">{STATUS_MEANING[claim.status]}</p>
        ) : null}
        <ClaimFlags claim={claim} />
      </div>

      {own ? (
        <p data-slot="own-claim" className="rounded-lg border bg-secondary p-3 text-ui">
          {OWN_CLAIM}
        </p>
      ) : null}

      {canEdit || canWithdraw ? (
        <div className="flex flex-wrap gap-2" data-slot="claim-actions">
          {canEdit ? (
            <Button
              type="button"
              variant={sentBack ? 'default' : 'outline'}
              disabled={!info.data}
              aria-label={CHANGE_CLAIM}
              onClick={() => {
                setEditing(true)
              }}
            >
              {CHANGE}
            </Button>
          ) : null}
          {canWithdraw ? (
            <Button
              type="button"
              variant="outline"
              disabled={withdraw.isPending}
              onClick={() => {
                setAsking(true)
              }}
            >
              {WITHDRAW}
            </Button>
          ) : null}
        </div>
      ) : null}

      {acts.length > 0 && decide ? (
        <div className="flex flex-wrap gap-2" data-slot="claim-actions">
          {acts.includes('approve') ? (
            <Button
              type="button"
              aria-disabled={decide.busy || undefined}
              className={WAITS}
              onClick={() => {
                decide.approve([seenOf(claim)])
              }}
            >
              {APPROVE}
            </Button>
          ) : null}
          {acts.includes('mark_paid') ? (
            <Button
              type="button"
              aria-disabled={decide.busy || undefined}
              className={WAITS}
              onClick={() => {
                decide.askPay(claim)
              }}
            >
              {MARK_PAID}
            </Button>
          ) : null}
          {acts.includes('send_back') ? (
            <Button
              type="button"
              variant="outline"
              aria-disabled={decide.busy || undefined}
              className={WAITS}
              onClick={() => {
                decide.askSendBack(claim)
              }}
            >
              {SEND_BACK}
            </Button>
          ) : null}
          {acts.includes('undo_approve') ? (
            <Button
              type="button"
              variant="outline"
              aria-disabled={decide.busy || undefined}
              className={WAITS}
              onClick={() => {
                decide.undo([seenOf(claim)])
              }}
            >
              {UNDO_APPROVE}
            </Button>
          ) : null}
        </div>
      ) : null}

      <dl className="flex flex-col gap-2">
        {view === 'approver' ? <Fact label={PERSON_LABEL}>{claim.person.name}</Fact> : null}
        <Fact label={DAY_FACT}>{formatDate(claim.spent_on)}</Fact>
        <Fact label={CATEGORY_LABEL}>{claim.category.name}</Fact>
        <Fact label={JOB_LABEL}>{claim.job.label}</Fact>
        <Fact label={GST_LABEL}>
          <Money value={claim.gst} currency="AUD" />
        </Fact>
        {claim.note ? (
          <Fact label={NOTE_FACT}>
            <span className="whitespace-pre-wrap">{claim.note}</span>
          </Fact>
        ) : null}
        <Fact label={SENT_LABEL}>
          {formatDate(claim.sent_at)}
          {claim.days_waiting !== null && claim.days_waiting !== undefined ? (
            <span className="text-muted-foreground"> · {waitingWords(claim.days_waiting)}</span>
          ) : null}
        </Fact>
        {claim.decided_by && (claim.status === 'approved' || claim.status === 'paid') ? (
          <Fact label={DECIDED_APPROVED}>
            {decidedWords(
              claim.decided_by.name,
              claim.decided_at ? formatDate(claim.decided_at) : null,
            )}
          </Fact>
        ) : null}
        {claim.decided_by && sentBack ? (
          <Fact label={DECIDED_SENT_BACK}>
            {decidedWords(
              claim.decided_by.name,
              claim.decided_at ? formatDate(claim.decided_at) : null,
            )}
          </Fact>
        ) : null}
        {claim.paid_on ? (
          <Fact label={PAID_LABEL}>
            {claim.paid_by
              ? decidedWords(claim.paid_by.name, formatDate(claim.paid_on))
              : formatDate(claim.paid_on)}
          </Fact>
        ) : null}
      </dl>

      <Receipt claim={claim} canChange={canEdit} info={info.data} />

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{WITHDRAW_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>{WITHDRAW_BODY}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{KEEP}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (withdraw.isPending) return
                withdraw.mutate(
                  { id: claim.id },
                  {
                    onSuccess: () => {
                      toast(CLAIM_WITHDRAWN)
                    },
                    onError: toastProblem,
                  },
                )
              }}
            >
              {WITHDRAW_YES}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** The receipt: a picture or a link through its own route, and on my own claim, swap and remove. */
function Receipt({
  claim,
  canChange,
  info,
}: {
  claim: Claim
  canChange: boolean
  info: ClaimFormInfo | undefined
}) {
  const put = usePutReceipt()
  const remove = useRemoveReceipt()
  const [asking, setAsking] = useQuestion()
  const ready = useReadyReceipt(info?.file_max_bytes ?? 0, (receipt) => {
    put.mutate(
      { id: claim.id, file: receipt.file },
      {
        onSuccess: () => {
          toast(RECEIPT_SAVED)
        },
      },
    )
  })
  const receipt = claim.receipt ?? null
  const href = receipt ? receiptHref(receipt.url) : null
  const picture = receipt !== null && receipt.content_type !== 'application/pdf'
  const busy = ready.reading || put.isPending || remove.isPending
  // The newest word wins: a new pick's own refusal, else the server's for the last one sent.
  const refusal =
    ready.error ??
    (put.error ? `${RECEIPT_FAILED}. ${changeDetail(put.error) ?? put.error.title}` : null)
  return (
    <section data-slot="claim-receipt" className="flex flex-col gap-2">
      <h3 className="text-ui font-semibold text-foreground">{RECEIPT}</h3>
      {receipt && href ? (
        picture ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="block w-fit max-w-full rounded-lg border bg-secondary"
          >
            <img
              // A swapped receipt keeps its address: a new picture is drawn for a new file.
              key={receipt.added_at}
              src={href}
              alt={RECEIPT_ALT}
              width={320}
              height={240}
              loading="lazy"
              className="max-h-80 w-auto max-w-full rounded-lg object-contain"
            />
            <span className="sr-only">
              {OPEN_RECEIPT} {NEW_TAB}
            </span>
          </a>
        ) : (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 w-fit items-center gap-2 rounded-lg border bg-card px-3 text-ui underline underline-offset-4 touch:min-h-11"
          >
            <FileText aria-hidden="true" className="size-4 text-muted-foreground" />
            {OPEN_RECEIPT_PDF}
            <span className="sr-only">{NEW_TAB}</span>
          </a>
        )
      ) : (
        <p className="text-ui text-muted-foreground">{NO_RECEIPT}</p>
      )}
      {receipt ? (
        <p className="text-caption text-muted-foreground">
          {sizeWords(receipt.size_bytes)}, added {formatDate(receipt.added_at)}
        </p>
      ) : null}
      {canChange && info ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ReceiptPick
              onPick={(file) => {
                put.reset()
                ready.take(file)
              }}
              disabled={busy}
              chooseLabel={receipt ? SWAP_RECEIPT : CHOOSE_FILE}
            />
            {receipt ? (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setAsking(true)
                }}
              >
                {REMOVE_RECEIPT}
              </Button>
            ) : null}
          </div>
          {busy ? (
            <p role="status" className="text-caption text-muted-foreground">
              {RECEIPT_READING}
            </p>
          ) : null}
          {refusal ? (
            <p role="alert" data-slot="receipt-problem" className="text-ui text-destructive-ink">
              {refusal}
            </p>
          ) : null}
          {claim.status === 'sent_back' ? (
            <p className="text-caption text-muted-foreground">{RECEIPT_CHANGE_SENDS_AGAIN}</p>
          ) : null}
        </>
      ) : null}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{REMOVE_RECEIPT_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>
              {REMOVE_RECEIPT_BODY}
              {claim.status === 'sent_back' ? ` ${RECEIPT_CHANGE_SENDS_AGAIN}` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{KEEP}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (remove.isPending) return
                remove.mutate(
                  { id: claim.id },
                  {
                    onSuccess: () => {
                      toast(RECEIPT_REMOVED)
                    },
                    onError: toastProblem,
                  },
                )
              }}
            >
              {REMOVE_RECEIPT}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
