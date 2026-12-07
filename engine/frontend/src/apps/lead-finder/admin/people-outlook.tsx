/**
 * Edit person's line on their Outlook calendar (PLAN-V35 T6-2, choice 40): who is connected (their
 * own Microsoft address, and since when), and the admin's Disconnect, which asks first. Each
 * person connects their own calendar, from their profile menu; an admin can only disconnect.
 *
 * It sits right after "HubSpot user", the other account a person is linked to. It gets the person
 * being edited, asks for its own data, and saves on its own, like the lines around it.
 *
 * - **Connected:** "Connected as jo@sample.example since 1 Dec 2026.", with Disconnect.
 * - **Microsoft refused the saved sign-in:** it says so, and Disconnect still deletes it.
 * - **Not connected:** it says so, and where the person connects. No button.
 * - **Calendar off:** the server's own words. No button.
 * - **The read failed:** one line, with Try again.
 *
 * The line keeps its two rows of words from the start, so the fields under it don't move as its
 * answer comes. Disconnect deletes the saved sign-in for good; the meetings already booked stay in
 * Outlook. Never a token on screen: the server sends none.
 */
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import type { Person } from '@/api/hooks'
import {
  useDisconnectPerson,
  usePersonConnection,
  type OutlookConnection,
} from '@/api/hooks/calendar'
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
import { formatDate } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { useAfter } from '@/lib/use-after'
import { cn } from '@/lib/utils'

export interface PersonLineProps {
  /** The person being edited. */
  person: Person
}

// --- Words --------------------------------------------------------------------------------------

const OUTLOOK_CALENDAR = 'Outlook calendar'
const DISCONNECT = 'Disconnect'
const DISCONNECTING = 'Disconnecting'
const CHECKING = 'Checking their Outlook calendar.'
const NOT_CONNECTED = 'Not connected. They connect from their own profile menu.'
const OFF = "Calendar isn't set up yet."
const FAILED = "This couldn't be loaded."
const TRY_AGAIN = 'Try again'
const DISCONNECT_WORDS =
  "Contour deletes their saved Microsoft sign-in. It can't read their calendar or book meetings in it until they connect again. Meetings already booked stay in Outlook."

/** "Connected as jo@sample.example since 1 Dec 2026." Each part only when the server says it. */
function connectedWords(connection: OutlookConnection): string {
  const who = connection.email ? ` as ${connection.email}` : ''
  const since = connection.connected_at ? ` since ${formatDate(connection.connected_at)}` : ''
  return `Connected${who}${since}.`
}

function reconnectWords(connection: OutlookConnection): string {
  const who = connection.email ? ` for ${connection.email}` : ''
  return `Microsoft no longer accepts the saved sign-in${who}. They need to connect again.`
}

function disconnectTitle(name: string): string {
  return `Disconnect ${name}'s Outlook calendar?`
}

function disconnectedWords(name: string): string {
  return `${name}'s Outlook calendar is disconnected.`
}

// --- The line -----------------------------------------------------------------------------------

/** The line's shape: its name over what it says, and room for one button at the end. */
function Line({ says, action }: { says: ReactNode; action?: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={OUTLOOK_CALENDAR}
      data-slot="outlook-line"
      className="flex min-h-10 items-center justify-between gap-3 text-ui"
    >
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold">{OUTLOOK_CALENDAR}</span>
        <span className="text-caption break-words text-muted-foreground">{says}</span>
      </span>
      {action}
    </div>
  )
}

/** While the answer comes: the row is there, and a still grey bar after 200 ms. */
function Checking() {
  const shown = useAfter()
  return (
    <span role="status" className="flex h-4 items-center">
      <span className="sr-only">{CHECKING}</span>
      <span
        aria-hidden="true"
        className={cn('block h-3 w-40 max-w-full rounded-sm bg-muted', !shown && 'invisible')}
      />
    </span>
  )
}

/** The admin's Disconnect: it asks first. */
function Disconnect({
  name,
  busy,
  onConfirm,
}: {
  name: string
  busy: boolean
  onConfirm: () => void
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={busy}>
          {busy ? DISCONNECTING : DISCONNECT}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{disconnectTitle(name)}</AlertDialogTitle>
          <AlertDialogDescription>{DISCONNECT_WORDS}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{DISCONNECT}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function OutlookCalendarLine({ person }: PersonLineProps): ReactNode {
  const connection = usePersonConnection(person.id)
  // Held here, not in the button: the button goes once the person is disconnected, and what
  // follows the answer (the words that say so) must still run.
  const disconnect = useDisconnectPerson(person.id)
  const data = connection.data

  const confirm = (): void => {
    if (disconnect.isPending) return
    disconnect.mutate(undefined, {
      onSuccess: () => {
        toast(disconnectedWords(person.name))
      },
      onError: toastProblem,
    })
  }
  const button = <Disconnect name={person.name} busy={disconnect.isPending} onConfirm={confirm} />

  if (data === undefined) {
    if (connection.isError) {
      return (
        <Line
          says={FAILED}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              // Named apart from the other Try again in Edit person (the HubSpot users' list).
              aria-label={`${TRY_AGAIN}: ${OUTLOOK_CALENDAR}`}
              onClick={() => {
                void connection.refetch()
              }}
            >
              {TRY_AGAIN}
            </Button>
          }
        />
      )
    }
    return <Line says={<Checking />} />
  }

  switch (data.state) {
    case 'connected':
      return <Line says={connectedWords(data)} action={button} />
    case 'reconnect':
      return <Line says={reconnectWords(data)} action={button} />
    case 'off':
      return <Line says={data.error ?? OFF} />
    case 'not_connected':
      return <Line says={NOT_CONNECTED} />
  }
}
