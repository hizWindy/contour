/**
 * An approver's changes to claims (PLAN-V35 T2-3, choices 15 to 17): approve, undo approve, mark
 * paid and send back. The list's batch bar and one claim's panel both use it, so each change says
 * the same thing wherever it was made.
 *
 * - **A batch answers in two parts:** the claims it changed, and the ones it left as they were,
 *   each with why (your own claim, already paid, changed by someone else). The changed ones are
 *   said in a toast; the others stay on the page in plain words until they are hidden.
 * - **Approve has Undo** in its toast, which takes the approval back for the same claims.
 * - **One change at a time:** a second click while one is on its way does nothing.
 * - **What was read is what is decided:** each claim goes with its change mark from the row or
 *   panel on screen (`seenOf`). One that changed since is left as it was, says so like any other
 *   claim a batch left, and is read again.
 * - A refusal for the whole request (no tick, a Viewer) shows in the server's own words.
 */
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ApiProblem } from '@/api/client'
import {
  seenOf,
  useApproveClaims,
  usePayClaims,
  useSendBack,
  useUndoApprove,
  type Claim,
  type ClaimBatch,
  type ClaimSeen,
  type ClaimSkipped,
} from '@/api/hooks/finance'
import { toastProblem } from '@/lib/problems'
import {
  approvedToast,
  NOT_CHANGED,
  paidToast,
  sentBackToast,
  skippedTitle,
  skipWords,
  UNDO,
  undoneToast,
} from '../words'

/** A claim a batch left as it was, with its words for the page. */
export interface SkippedClaim extends ClaimSkipped {
  /** Whose claim and what for, when the page knows it. */
  label: string | null
}

export interface Decide {
  /** A change is on its way. */
  busy: boolean
  /**
   * Each claim goes as the approver reads it now (`seenOf`). `done` runs once the answer is in,
   * whatever it left as it was.
   */
  approve: (claims: readonly ClaimSeen[], done?: () => void) => void
  undo: (claims: readonly ClaimSeen[], done?: () => void) => void
  pay: (claims: readonly ClaimSeen[], paidOn: string, done?: () => void) => void
  sendBack: (claim: Claim, note: string, done?: () => void) => void
  /** Why the last Send back was refused, for its dialog. */
  sendBackProblem: ApiProblem | null
  clearSendBack: () => void
  /** What the last batch left as it was. */
  skipped: readonly SkippedClaim[]
  clearSkipped: () => void
}

/** `labelOf` names a claim for the "left as it was" list: the page's rows know it. */
export function useDecide(labelOf: (id: string) => string | null): Decide {
  const approveClaims = useApproveClaims()
  const undoApprove = useUndoApprove()
  const payClaims = usePayClaims()
  const sendClaimBack = useSendBack()
  const [skipped, setSkipped] = useState<readonly SkippedClaim[]>([])
  // A second click lands before the buttons are drawn as off: this stops it at once.
  const running = useRef(false)

  const report = (batch: ClaimBatch, words: (count: number) => string, undo?: () => void): void => {
    setSkipped(batch.skipped.map((one) => ({ ...one, label: labelOf(one.id) })))
    if (batch.done.length > 0) {
      toast(words(batch.done.length), undo ? { action: { label: UNDO, onClick: undo } } : undefined)
    } else if (batch.skipped.length === 1 && batch.skipped[0]) {
      // One claim, from its own panel: its reason is said at once, over the panel too.
      toast.error(skippedTitle(1), { description: skipWords(batch.skipped[0]) })
    } else if (batch.skipped.length > 1) {
      toast.error(NOT_CHANGED, { description: skippedTitle(batch.skipped.length) })
    }
  }

  const settled = (): void => {
    running.current = false
  }

  const undo = (claims: readonly ClaimSeen[], done?: () => void): void => {
    if (running.current || claims.length === 0) return
    running.current = true
    undoApprove.mutate(
      { claims: [...claims] },
      {
        onSuccess: (batch) => {
          report(batch, undoneToast)
          done?.()
        },
        onError: toastProblem,
        onSettled: settled,
      },
    )
  }

  const approve = (claims: readonly ClaimSeen[], done?: () => void): void => {
    if (running.current || claims.length === 0) return
    running.current = true
    approveClaims.mutate(
      { claims: [...claims] },
      {
        onSuccess: (batch) => {
          // Undo takes back what this approval made: the claims as they are now.
          const approved = batch.done.map(seenOf)
          report(batch, approvedToast, () => {
            undo(approved)
          })
          done?.()
        },
        onError: toastProblem,
        onSettled: settled,
      },
    )
  }

  const pay = (claims: readonly ClaimSeen[], paidOn: string, done?: () => void): void => {
    if (running.current || claims.length === 0) return
    running.current = true
    payClaims.mutate(
      { claims: [...claims], paidOn },
      {
        onSuccess: (batch) => {
          report(batch, paidToast)
          done?.()
        },
        onError: toastProblem,
        onSettled: settled,
      },
    )
  }

  const sendBack = (claim: Claim, note: string, done?: () => void): void => {
    if (running.current) return
    running.current = true
    sendClaimBack.mutate(
      { claim: seenOf(claim), note },
      {
        onSuccess: () => {
          toast(sentBackToast(claim.person.name))
          done?.()
        },
        // The dialog shows the refusal itself, under the note.
        onSettled: settled,
      },
    )
  }

  return {
    busy:
      approveClaims.isPending ||
      undoApprove.isPending ||
      payClaims.isPending ||
      sendClaimBack.isPending,
    approve,
    undo,
    pay,
    sendBack,
    sendBackProblem: sendClaimBack.error,
    clearSendBack: sendClaimBack.reset,
    skipped,
    clearSkipped: () => {
      setSkipped([])
    },
  }
}
