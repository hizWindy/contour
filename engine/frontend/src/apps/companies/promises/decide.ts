/**
 * Done and Not a promise (PLAN-V41 T3-3; DESIGN.md "Act at once, undo after"). The promise leaves
 * the list and its rows' count goes down in the same click, the server is told at once, and a toast
 * says "Done: Send the revised floor plan" with Undo.
 *
 * - **It leaves for everyone** with the Meetings tick, and Undo brings it back for everyone.
 * - **Undo** puts it back where it was, with the focus on it, then opens it again on the server.
 *   Pressed before the server has answered, it follows the answer.
 * - **The server says no:** it is back on the list, and a toast says why.
 * - **Nothing goes to HubSpot.** A promise whose task is still open there says so in the toast.
 *
 * It runs outside React, as Stop trying does (`call-logs/stop-trying.ts`), because the toast
 * outlives the page. Its Undo acts only for the person who pressed the button, never for the next
 * one to sign in on that browser.
 */
import { MutationObserver, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import type { SignIn } from '@/api/hooks/auth'
import {
  changeCompanyPromises,
  changePromiseCounts,
  companyPromisesKey,
  decidePromiseOptions,
  decidingKey,
  promisesKey,
  type ClientPromise,
  type CompanyPromises,
} from '@/api/hooks/promises'
import { queryKeys } from '@/api/query'
import { focusUndone } from '@/lib/message-focus'
import { changeDetail } from '@/lib/problems'
import { withoutPromise, withPromiseBack } from './rules'
import { BACK_ON_LIST, decidedWords, NOT_BACK, NOT_SAVED, TASK_STAYS, UNDO } from './words'

/** Who is signed in now, or null with sign-in off. */
function signedInAs(client: QueryClient): string | null {
  const signIn = client.getQueryData<SignIn>(queryKeys.auth.me())
  return signIn?.state === 'signed_in' ? signIn.user.id : null
}

/** Its place in the longest list on screen, to put it back there. -1: it has gone already. */
function placeOf(client: QueryClient, companyKey: string, id: string): number {
  const places = client
    .getQueriesData<CompanyPromises>({ queryKey: companyPromisesKey(companyKey) })
    .map(([, list]) => list?.promises.findIndex((promise) => promise.id === id) ?? -1)
  return Math.max(-1, ...places)
}

/** Takes a promise off its company's list, at once, with Undo. */
export function decidePromise(
  client: QueryClient,
  companyKey: string,
  promise: ClientPromise,
  state: 'done' | 'not_a_promise',
): void {
  const place = placeOf(client, companyKey, promise.id)
  // Pressed twice before the row has gone: it is on its way already.
  if (place === -1) return
  const by = signedInAs(client)

  const takeOff = (): void => {
    // A read still on its way would land its older answer on top.
    void client.cancelQueries({ queryKey: companyPromisesKey(companyKey) })
    changeCompanyPromises(client, companyKey, (list) => withoutPromise(list, promise.id))
    changePromiseCounts(client, companyKey, (count) => count - 1)
  }
  const putBack = (): void => {
    void client.cancelQueries({ queryKey: companyPromisesKey(companyKey) })
    changeCompanyPromises(client, companyKey, (list) => withPromiseBack(list, promise, place))
    changePromiseCounts(client, companyKey, (count) => count + 1)
  }
  /** The brief shows 3, so the next one comes up. Once, after the last of several quick presses. */
  const askAgain = (): void => {
    if (client.isMutating({ mutationKey: decidingKey() }) > 0) return
    void client.invalidateQueries({ queryKey: promisesKey() })
  }

  let answered = false
  let undone = false

  const undoOnServer = (): void => {
    new MutationObserver(client, decidePromiseOptions())
      .mutate({ id: promise.id, state: 'open' })
      .then(askAgain, (error: unknown) => {
        takeOff()
        const detail = changeDetail(toApiProblem(error))
        toast.error(NOT_BACK, detail ? { description: detail } : undefined)
        askAgain()
      })
  }

  takeOff()
  const said = toast(decidedWords(state, promise), {
    description: state === 'done' && promise.task_state === 'open' ? TASK_STAYS : undefined,
    action: {
      label: UNDO,
      onClick: () => {
        if (undone || signedInAs(client) !== by) return
        undone = true
        putBack()
        toast(BACK_ON_LIST)
        focusUndone(`[data-promise="${CSS.escape(promise.id)}"] [data-slot="promise-said"]`)
        // Before the server has answered, the undo waits for the answer (below).
        if (answered) undoOnServer()
      },
    },
  })
  new MutationObserver(client, decidePromiseOptions()).mutate({ id: promise.id, state }).then(
    () => {
      answered = true
      if (undone) undoOnServer()
      else askAgain()
    },
    (error: unknown) => {
      // After an Undo it is back already, and nothing was saved.
      if (!undone) {
        undone = true
        putBack()
        toast.dismiss(said)
        const detail = changeDetail(toApiProblem(error))
        toast.error(NOT_SAVED, detail ? { description: detail } : undefined)
      }
      askAgain()
    },
  )
}
