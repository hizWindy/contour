/**
 * What to tell a person about a failed call, beyond the backend's own title and detail.
 *
 * The backend sends a stable `code` with some problems. This turns the code into one plain next
 * step. A problem without a known code gets no hint: its `detail` already says what to do.
 *
 * The words follow PLAN-V15 "Words for errors": no command, file name or local address, ever.
 */
import { toast } from 'sonner'
import { toApiProblem, type ApiProblem } from '@/api/client'
import { problemKind } from '@/api/connection'

const HINTS: Record<string, string> = {
  hubspot_names_not_approved:
    'Researching from HubSpot names needs approval first. Ask an admin to switch it on.',
  run_not_active: 'That run has already ended. Reload the page to see its final state.',
  too_many_rows: 'Narrow the filters so that fewer than 2,000 leads match, then export again.',
  discovery_too_large:
    'Pick fewer cities, triggers or areas, so the plan fits inside the limit for one run.',
  idempotency_key_reused:
    'This click was already used for a different run. Reload the page and try again.',
  // Call notes (PLAN-V18 T3-8): only what the server's words don't say. Its details end with the
  // next step (T1-8), so the other call notes and call prep codes get no hint here.
  call_notes_off: 'Until then, log your calls in HubSpot as before.',
  hubspot_writes_off:
    'Your calls wait here until HubSpot can be written to. You can still check and change them.',
}

/** One plain next step for the problem's `code`, or `null`. */
export function problemHint(problem: ApiProblem): string | null {
  return problem.code !== null && problem.code in HINTS ? (HINTS[problem.code] ?? null) : null
}

/*
  A change (a button press) is never repeated by itself, so the words a read uses ("We'll try
  again in 10 seconds") would be wrong for it. A change that ran out of time may still have gone
  through, so it says to check first.
*/
const CHANGE_DETAILS: Partial<Record<string, string>> = {
  offline: "Nothing was sent. Try again once you're back online.",
  unreachable: 'Try again in a moment.',
  updating: 'Try again in about a minute.',
  timeout: 'It may still have gone through. Reload the page to check before you try again.',
}

/** What to say under the title of a failed change. */
export function changeDetail(problem: ApiProblem): string | null {
  const kind = problemKind(problem)
  return (kind && CHANGE_DETAILS[kind]) ?? problem.detail
}

/**
 * Shows a failed call as a toast: the title, and the detail and hint under it. For a change the
 * person made from a button (reject, stop, export), where there is no place on the page for the
 * error. The error can be anything that was thrown.
 */
export function toastProblem(error: unknown): void {
  const problem = toApiProblem(error)
  const description = [changeDetail(problem), problemHint(problem)].filter(Boolean).join(' ')
  // The demo site resetting its samples is not an error (PLAN-V39 choice 12): the server's own
  // words, in a plain toast, and the button can be pressed again.
  const say = problemKind(problem) === 'resetting' ? toast : toast.error
  say(problem.title, description ? { description } : undefined)
}
