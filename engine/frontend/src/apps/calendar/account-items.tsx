/**
 * Calendar's rows in the profile menu (PLAN-V35 T6-2, choice 40), before "Change password". They
 * load late (`parts.ts`).
 *
 * - **Not connected:** "Connect Outlook calendar". One press starts Microsoft's sign-in, and the
 *   browser goes there.
 * - **Connected:** "Outlook connected as jo@sample.example", then "Disconnect Outlook calendar",
 *   which asks first (`frame.tsx`).
 * - **Microsoft refused the saved sign-in:** it says so, with "Connect Outlook calendar".
 * - **Nothing** for someone without the tick, while Calendar is off (no button that can't work),
 *   and until the read is in: the frame starts it as the app opens, so it is there by the time the
 *   menu is.
 * - **A Viewer** sees whether Outlook is connected, and no row that changes it.
 */
import { useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, CalendarX } from 'lucide-react'
import { useOutlookConnection } from '@/api/hooks/calendar'
import { useCan, useCanWrite } from '@/auth/can'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { openDisconnect } from './disconnect-store'
import { connectOutlook } from './use-connect'
import { CONNECT, DISCONNECT_OUTLOOK, OUTLOOK_CONNECTED, OUTLOOK_NEEDS_SIGN_IN } from './words'

/** A line of the menu that says something and does nothing. */
function Says({ children }: { children: string }) {
  return (
    <p
      data-slot="outlook-state"
      className="px-2 py-1 text-caption break-words text-muted-foreground"
    >
      {children}
    </p>
  )
}

/** Who is connected, on two lines: the state, then the Microsoft email it is connected as. */
function Connected({ email }: { email: string | null }) {
  if (!email) return <Says>{`${OUTLOOK_CONNECTED}.`}</Says>
  return (
    <p data-slot="outlook-state" className="flex flex-col px-2 py-1 text-caption">
      <span className="font-semibold text-foreground">{OUTLOOK_CONNECTED}</span>
      {/* Read out as one sentence, the same words the page uses. */}
      <span className="sr-only"> as </span>
      <span title={email} className="truncate text-muted-foreground">
        {email}
      </span>
    </p>
  )
}

function ConnectItem() {
  const client = useQueryClient()
  return (
    <DropdownMenuItem
      className="touch:min-h-11"
      onSelect={() => {
        // A plain call, not this row's state: the row is gone as the menu closes.
        void connectOutlook(client)
      }}
    >
      <CalendarPlus aria-hidden="true" />
      {CONNECT}
    </DropdownMenuItem>
  )
}

function Items() {
  const mayChange = useCanWrite('calendar.book')
  const connection = useOutlookConnection().data
  if (!connection || connection.state === 'off') return null
  if (connection.state === 'connected') {
    return (
      <>
        <Connected email={connection.email ?? null} />
        {mayChange ? (
          <DropdownMenuItem
            className="touch:min-h-11"
            onSelect={() => {
              // After the menu has shut and given the focus back, so the card keeps it.
              window.setTimeout(openDisconnect, 0)
            }}
          >
            <CalendarX aria-hidden="true" />
            {DISCONNECT_OUTLOOK}
          </DropdownMenuItem>
        ) : null}
      </>
    )
  }
  if (connection.state === 'reconnect') {
    return (
      <>
        <Says>{`${OUTLOOK_NEEDS_SIGN_IN}.`}</Says>
        {mayChange ? <ConnectItem /> : null}
      </>
    )
  }
  return mayChange ? <ConnectItem /> : null
}

/** Only with the "Book meetings in Outlook" tick, as the tab itself. */
export function CalendarAccountItems() {
  return useCan('calendar.book') ? <Items /> : null
}
