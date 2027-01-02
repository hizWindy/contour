/**
 * Calendar's part in the app frame (PLAN-V35 T6-2), drawn once on every page for someone who sees
 * Calendar. It loads late (`parts.ts`), after the first visit.
 *
 * - **It reads whether Outlook is connected,** once a visit (`GET /calendar/connection`, our own
 *   table, no call to Microsoft), so the profile menu has its rows the moment it opens, and the
 *   Calendar tab opens on the Connect prompt for someone not connected, with no grid first.
 * - **It holds "Disconnect your Outlook calendar?"**, which the profile menu's row opens. The
 *   card stays while the change is on its way, so a second press sends nothing.
 * - **It brings a booking card back** (PLAN-V41 T1-2), after an Undo or when something has to be
 *   fixed, and offers once what a closed tab didn't send (`booking/returned.tsx`).
 */
import { toast } from 'sonner'
import { useDisconnectOutlook, useOutlookConnection } from '@/api/hooks/calendar'
import { useCan } from '@/auth/can'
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
import { toastProblem } from '@/lib/problems'
import { ReturnedBookings } from './booking/returned'
import { closeDisconnect, useDisconnectOpen } from './disconnect-store'
import {
  DISCONNECT,
  DISCONNECT_MINE_TITLE,
  DISCONNECT_MINE_WORDS,
  DISCONNECTED,
  DISCONNECTING,
} from './words'

function DisconnectMine() {
  const open = useDisconnectOpen()
  const disconnect = useDisconnectOutlook()
  const busy = disconnect.isPending
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) closeDisconnect()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{DISCONNECT_MINE_TITLE}</AlertDialogTitle>
          <AlertDialogDescription>{DISCONNECT_MINE_WORDS}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={(event) => {
              // The card closes once the server has answered, not at the press.
              event.preventDefault()
              if (busy) return
              disconnect.mutate(undefined, {
                onSuccess: () => {
                  toast(DISCONNECTED)
                  closeDisconnect()
                },
                onError: toastProblem,
              })
            }}
          >
            {busy ? DISCONNECTING : DISCONNECT}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function CalendarFrame() {
  const allowed = useCan('calendar.book')
  useOutlookConnection(allowed)
  return allowed ? (
    <>
      <DisconnectMine />
      <ReturnedBookings />
    </>
  ) : null
}
