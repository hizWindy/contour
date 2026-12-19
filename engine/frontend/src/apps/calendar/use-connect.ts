/**
 * Starting "Connect Outlook calendar" (PLAN-V35 T6-2, choice 40): one press asks the server for
 * Microsoft's sign-in address for this person, and the browser goes there, a full page load.
 * Microsoft sends it back to the Calendar tab, which says how it went (`use-return-words.ts`).
 *
 * - **Only to Microsoft.** The address must be an https address on Microsoft's sign-in host. Any
 *   other is never opened: the person is told, and nothing is connected.
 * - **On the demo site, only to the site's own return address** (PLAN-V39 T4-3): nothing there
 *   reaches Microsoft, so the server answers with this site's own return path, and the browser
 *   never leaves the demo. Only where the server says this is the demo; live still refuses it.
 * - **One press, one sign-in.** It is busy from the press until the page is left, on every Connect
 *   button at once (the page's, Home's and the profile menu's), so a second press starts nothing.
 *   If the browser's Back brings this page back as it was, it works again.
 * - **It starts from anywhere.** `connectOutlook` is a plain function with a small store, not a
 *   hook's state: the profile menu's row is gone the moment it is pressed.
 * - **A refusal** (Calendar off, or sign-in off on this computer) shows in the server's own words,
 *   and the Calendar reads are asked again, since the state on screen may be old.
 */
import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type { SignIn } from '@/api/hooks/auth'
import { calendarChanged, startConnecting } from '@/api/hooks/calendar'
import { queryKeys } from '@/api/query'
import { toastProblem } from '@/lib/problems'
import { BAD_ADDRESS_TITLE, BAD_ADDRESS_WORDS } from './words'

/** Leaving the site: an object's method, so a test can stand in for it (jsdom can't leave). */
export const outside = {
  go(address: string): void {
    window.location.assign(address)
  },
}

/** Microsoft's sign-in host: the one place Connect may send the browser. */
const MICROSOFT_HOST = 'login.microsoftonline.com'
/** Microsoft's addresses are long (a state, a challenge, where to come back), but not endless. */
const MAX_ADDRESS = 4000

/** The address when it is Microsoft's sign-in over https, else null. */
export function microsoftAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_ADDRESS) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== MICROSOFT_HOST) return null
  if (url.username !== '' || url.password !== '' || url.port !== '') return null
  return url.href
}

/** The demo's stand-in for Microsoft's page: this site's own return route, and its code. */
const DEMO_RETURN = '/api/v1/calendar/connect/return'

/**
 * The address when it is this site's own return path (a path, its search, nothing else), else
 * null. Only the demo site's server answers with one.
 */
export function demoReturnAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_ADDRESS) return null
  if (!value.startsWith(`${DEMO_RETURN}?`) || /[\\\s]/.test(value)) return null
  let url: URL
  try {
    url = new URL(value, window.location.origin)
  } catch {
    return null
  }
  if (url.origin !== window.location.origin || url.pathname !== DEMO_RETURN) return null
  return `${url.pathname}${url.search}`
}

/** True when the server said this is the demo site, for whoever is signed in here. */
function onDemoSite(client: QueryClient): boolean {
  const me = client.getQueryData<SignIn>(queryKeys.auth.me())
  return me !== undefined && me.state !== 'signed_out' && me.demo === true
}

// --- Busy, from the press until the page is left ----------------------------------------------

let busy = false
const listeners = new Set<() => void>()

function setBusy(next: boolean): void {
  if (busy === next) return
  busy = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The sign-in is over, or never left: Connect works again. Also for a test's clean start. */
export function connectingDone(): void {
  setBusy(false)
}

// Back from Microsoft's page can bring this page back exactly as it was left.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) connectingDone()
})

/**
 * Starts the sign-in and leaves for Microsoft. It never throws: a failure is a toast. It answers
 * true when the browser was sent on.
 */
export async function connectOutlook(client: QueryClient): Promise<boolean> {
  if (busy) return false
  setBusy(true)
  try {
    const address = await startConnecting()
    const safe =
      microsoftAddress(address) ?? (onDemoSite(client) ? demoReturnAddress(address) : null)
    if (safe === null) {
      toast.error(BAD_ADDRESS_TITLE, { description: BAD_ADDRESS_WORDS })
      setBusy(false)
      return false
    }
    // Still busy: the page is on its way out.
    outside.go(safe)
    return true
  } catch (error) {
    toastProblem(error)
    void calendarChanged(client)
    setBusy(false)
    return false
  }
}

/** For a Connect button: `busy` is true from any Connect's press until the page is left. */
export function useConnectOutlook(): { connect: () => void; busy: boolean } {
  const client = useQueryClient()
  const isBusy = useSyncExternalStore(
    subscribe,
    () => busy,
    () => false,
  )
  return {
    connect: () => {
      void connectOutlook(client)
    },
    busy: isBusy,
  }
}
