/**
 * The lead card's action row, under the strip (PLAN-V34 T4-3, choice 25): Send to HubSpot first,
 * the card's one Navy button ("In HubSpot" and an arrow once sent, `../send-lead.tsx`), then
 * Watch, Reject (with a reason), Re-check and Delete, and Print the profile for a Tier A lead. The
 * mark sits on the right: Would call and Wouldn't call (PLAN-V29 T1-4, `../../marks.tsx`; they
 * were Useful and Not useful). On a phone the buttons are a grid of two columns, Send to HubSpot
 * across both.
 *
 * Watch, Reject and the mark change the lead, and each shows a toast with Undo, which sends back
 * the exact values from before. Reject asks for a reason from a fixed list (PLAN-V9 D1), and so
 * does Wouldn't call ("Why not?"). Re-check costs money, so it asks first, with the cost, and has
 * no Undo. Send to HubSpot previews first and writes once only.
 *
 * Delete (PLAN-V34 choices 8 to 10) moves the lead to the recycle bin at once, with no box: the
 * toast's Undo brings it back (choice 9). A lead in HubSpot stays there, and the toast says so.
 * Then the card leaves (`onDeleted`): its page goes back, and Results' side panel closes. A deleted
 * card, opened by its id, has no Delete.
 *
 * A person who may only look (a Viewer) sees the mark in words, a sent lead's link, and no buttons.
 */
import { useQueryClient } from '@tanstack/react-query'
import { Bookmark, BookmarkCheck, Printer, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { usePatchLead, useRecheckLead } from '@/api/hooks'
import { undoDeleteLeads, useDeleteLeads, type LeadsDeleted } from '@/api/hooks/lead-delete'
import type { LeadDetail, LeadPatch } from '@/api/types'
import { useCan, useCanWrite } from '@/auth/can'
import { Money } from '@/components/money'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import { MarkButtons, MarkNote } from '../../marks'
import { RejectDialog } from '../../reject-reasons'
import { SendLead } from '../send-lead'

/** The values a change touches, as they were before it, for Undo. The mark has its own Undo. */
function before(lead: LeadDetail, patch: LeadPatch): LeadPatch {
  const previous: LeadPatch = {}
  if ('status' in patch) previous.status = lead.status === 'sent' ? 'new' : lead.status
  if ('status' in patch || 'reject_reason' in patch) {
    previous.reject_reason = lead.reject_reason
    previous.reject_note = lead.reject_note
  }
  if ('note' in patch) previous.note = lead.note
  return previous
}

/** The toast after a Delete: what happened, and Undo when this Delete moved the lead. */
function deletedToast(answer: LeadsDeleted, undo: (deletedAt: string) => void): void {
  if (answer.deleted === 0 || answer.deleted_at === null) {
    toast('This lead was already deleted.')
    return
  }
  const deletedAt = answer.deleted_at
  toast('Lead deleted.', {
    description: answer.in_hubspot > 0 ? 'It stays in HubSpot.' : undefined,
    action: {
      label: 'Undo',
      onClick: () => {
        undo(deletedAt)
      },
    },
  })
}

export interface ActionsProps {
  lead: LeadDetail
  /** After a Delete: the card's page goes back, and Results' side panel closes. */
  onDeleted?: () => void
}

export function Actions({ lead, onDeleted }: ActionsProps) {
  const navigate = useNavigate()
  const patchLead = usePatchLead()
  const recheck = useRecheckLead()
  const queryClient = useQueryClient()
  const deleteLeads = useDeleteLeads()
  const [rejecting, setRejecting] = useState(false)
  const canResultsWrite = useCanWrite('lead_finder.results')
  const canSeeHubSpot = useCan('lead_finder.send_to_hubspot')
  const canSendHubSpot = useCanWrite('lead_finder.send_to_hubspot')
  const canStartRun = useCanWrite('lead_finder.start_run')
  // A Viewer with the HubSpot tick still gets a sent lead's link.
  const showSend = canSendHubSpot || (canSeeHubSpot && lead.status === 'sent')
  const hasGroupActions = canResultsWrite || showSend || canStartRun

  const change = (patch: LeadPatch, done: string, onDone?: () => void): void => {
    const undo = before(lead, patch)
    patchLead.mutate(
      { leadId: lead.id, patch },
      {
        onSuccess: () => {
          onDone?.()
          toast(done, {
            action: {
              label: 'Undo',
              onClick: () => {
                patchLead.mutate({ leadId: lead.id, patch: undo }, { onError: toastProblem })
              },
            },
          })
        },
        onError: toastProblem,
      },
    )
  }

  const remove = (): void => {
    deleteLeads.mutate([lead.id], {
      onSuccess: (answer) => {
        deletedToast(answer, (deletedAt) => {
          void undoDeleteLeads(queryClient, { leadIds: answer.lead_ids, deletedAt }).catch(
            toastProblem,
          )
        })
        onDeleted?.()
      },
      onError: toastProblem,
    })
  }

  const watching = lead.status === 'watching'
  return (
    <div
      data-slot="lead-actions"
      className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
    >
      {hasGroupActions ? (
        <div
          // A phone gets a tidy two-column grid of equal buttons, Send to HubSpot across both;
          // wider screens keep one row.
          className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center max-sm:[&>*]:w-full"
          role="group"
          aria-label="Actions"
        >
          {showSend ? (
            <SendLead lead={lead} canSend={canSendHubSpot} className="max-sm:col-span-2" />
          ) : null}
          {canResultsWrite ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={patchLead.isPending || lead.status === 'sent'}
                onClick={() => {
                  change(
                    { status: watching ? 'new' : 'watching' },
                    watching ? 'Not watching any more.' : 'Watching.',
                  )
                }}
              >
                {watching ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
                {watching ? 'Stop watching' : 'Watch'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={
                  patchLead.isPending || lead.status === 'rejected' || lead.status === 'sent'
                }
                onClick={() => {
                  setRejecting(true)
                }}
              >
                <XCircle aria-hidden="true" />
                Reject
              </Button>
            </>
          ) : null}
          {canStartRun ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="outline" disabled={recheck.isPending}>
                  <RefreshCw aria-hidden="true" />
                  Re-check
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Research {lead.company} again?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This searches the web again, even where memory is fresh. It costs money: up to
                    the company cap, last time <Money value={lead.research.cost_usd} />. It
                    can&apos;t be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => {
                      recheck.mutate(lead.id, {
                        onSuccess: (run) => {
                          void navigate(`/runs/${run.id}`)
                        },
                        onError: toastProblem,
                      })
                    }}
                  >
                    Research again
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
          {canResultsWrite && !lead.deleted_at ? (
            <Button
              type="button"
              variant="outline"
              disabled={deleteLeads.isPending}
              onClick={remove}
            >
              <Trash2 aria-hidden="true" />
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
      {/* Levi's one-page profile, for a Tier A lead (PLAN-V16 T3-7). */}
      {lead.tier === 'A' ? (
        <Button asChild type="button" size="sm" variant="ghost" className="w-fit">
          <Link to={`/leads/${lead.id}/profile`}>
            <Printer aria-hidden="true" />
            Print the profile
          </Link>
        </Button>
      ) : null}
      <div className="sm:ml-auto">
        {canResultsWrite ? <MarkButtons lead={lead} /> : <MarkNote lead={lead} />}
      </div>

      <RejectDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={`Reject ${lead.company}`}
        pending={patchLead.isPending}
        onReject={(reason, note) => {
          change(
            { status: 'rejected', reject_reason: reason, reject_note: note },
            'Rejected.',
            () => {
              setRejecting(false)
            },
          )
        }}
      />
    </div>
  )
}
