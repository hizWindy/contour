/**
 * The lead card's action row, under the strip (PLAN-V34 T4-3, choice 25): Send to HubSpot first,
 * the card's one Navy button ("In HubSpot" and an arrow once sent, `../send-lead.tsx`), then
 * Watch, Reject (with a reason) and Re-check, and Print the profile for a Tier A lead. The mark sits on the
 * right: Would call and Wouldn't call (PLAN-V29 T1-4, `../../marks.tsx`; they were Useful and Not
 * useful). On a phone the buttons are a grid of two columns, Send to HubSpot across both.
 *
 * Watch, Reject and the mark change the lead, and each shows a toast with Undo, which sends back
 * the exact values from before. Reject asks for a reason from a fixed list (PLAN-V9 D1), and so
 * does Wouldn't call ("Why not?"). Re-check costs money, so it asks first, with the cost, and has
 * no Undo. Send to HubSpot previews first and writes once only. A person who may only look (a
 * Viewer) sees the mark in words, a sent lead's link, and no buttons.
 */
import { Bookmark, BookmarkCheck, Printer, RefreshCw, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { usePatchLead, useRecheckLead } from '@/api/hooks'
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

export function Actions({ lead }: { lead: LeadDetail }) {
  const navigate = useNavigate()
  const patchLead = usePatchLead()
  const recheck = useRecheckLead()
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
          {/* PLAN-V34 Part 1 (choice 9): Delete goes here, after Re-check. One lead's Delete has no
              box: the lead goes at once, with Undo in the toast. */}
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
