/**
 * Stop trying (PLAN-V41 T3-1, choice 33; DESIGN.md "Act at once, undo after"). The person leaves
 * the list and the tab's count goes down in the same click, the server is told at once, and a toast
 * says "Stopped trying Jo Sample." with Undo.
 *
 * - **Undo** puts them back where they were, with the focus on their row, then takes it back on the
 *   server. Pressed before the server has answered, the undo follows the answer.
 * - **Once the server has answered,** the list is asked for again: its order is the right one.
 * - **The server says no:** they are back on the list, and a toast says why.
 * - **They come back by themselves** when I ring them again and nobody answers (the server's rule).
 *
 * It runs outside React, like a call's removal (`remove.ts`), because the toast outlives the page.
 * Its Undo acts only for the person who pressed Stop trying, never for the next one to sign in on
 * that browser.
 */
import { MutationObserver, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import type { SignIn } from '@/api/hooks/auth'
import {
  stopTryingOptions,
  tryAgainKey,
  undoStopTryingOptions,
  type TryAgainItem,
  type TryAgainPages,
} from '@/api/hooks/try-again'
import { queryKeys } from '@/api/query'
import { focusUndone } from '@/lib/message-focus'
import { changeDetail } from '@/lib/problems'
import { tryAgainRow } from './try-again-focus'
import { stopOf } from './try-again-rules'
import { backWords, nameOf, notBackWords, notStoppedWords, stoppedWords } from './try-again-words'
import { UNDO } from './words'

/** Where someone was on the list, to put them back there. */
interface Place {
  page: number
  index: number
}

function placeOf(list: TryAgainPages | undefined, key: string): Place | null {
  for (const [page, { items }] of (list?.pages ?? []).entries()) {
    const index = items.findIndex((item) => item.key === key)
    if (index !== -1) return { page, index }
  }
  return null
}

/** The counts are of the whole list, so every page in the cache has them. */
function counted(list: TryAgainPages, item: TryAgainItem, by: 1 | -1): TryAgainPages {
  return {
    ...list,
    pages: list.pages.map((page) => ({
      ...page,
      total: Math.max(0, page.total + by),
      good_now: item.good_now ? Math.max(0, page.good_now + by) : page.good_now,
    })),
  }
}

/** The list without them. The same list when they aren't on it. */
export function withoutPerson(list: TryAgainPages, item: TryAgainItem): TryAgainPages {
  if (placeOf(list, item.key) === null) return list
  const fewer = counted(list, item, -1)
  return {
    ...fewer,
    pages: fewer.pages.map((page) => ({
      ...page,
      items: page.items.filter((one) => one.key !== item.key),
    })),
  }
}

/** The list with them back where they were. The same list when they are on it already. */
export function withPersonBack(
  list: TryAgainPages,
  item: TryAgainItem,
  place: Place,
): TryAgainPages {
  if (placeOf(list, item.key) !== null) return list
  const more = counted(list, item, 1)
  // The page they were on may have gone since: then the last one.
  const page = Math.min(place.page, more.pages.length - 1)
  return {
    ...more,
    pages: more.pages.map((one, index) =>
      index === page
        ? {
            ...one,
            items: [...one.items.slice(0, place.index), item, ...one.items.slice(place.index)],
          }
        : one,
    ),
  }
}

/** Who is signed in now, or null with sign-in off. */
function signedInAs(client: QueryClient): string | null {
  const signIn = client.getQueryData<SignIn>(queryKeys.auth.me())
  return signIn?.state === 'signed_in' ? signIn.user.id : null
}

/** Takes someone off my Try again list, at once, with Undo. */
export function stopTrying(client: QueryClient, item: TryAgainItem): void {
  const queryKey = tryAgainKey()
  const place = placeOf(client.getQueryData<TryAgainPages>(queryKey), item.key)
  // Pressed twice before the row has gone: it is on its way already.
  if (place === null) return
  const by = signedInAs(client)
  const name = nameOf(item)

  /** Changes the list on screen. A read still on its way would land its older answer on top. */
  const show = (change: (list: TryAgainPages) => TryAgainPages): void => {
    void client.cancelQueries({ queryKey })
    client.setQueryData<TryAgainPages>(queryKey, (list) => (list ? change(list) : list))
  }
  const takeOff = (): void => {
    show((list) => withoutPerson(list, item))
  }
  const putBack = (): void => {
    show((list) => withPersonBack(list, item, place))
  }
  const askAgain = (): void => {
    void client.invalidateQueries({ queryKey })
  }

  let stopId: string | null = null
  let undone = false

  const undoOnServer = (id: string): void => {
    new MutationObserver(client, undoStopTryingOptions()).mutate(id).then(askAgain, (error) => {
      takeOff()
      const detail = changeDetail(toApiProblem(error))
      toast.error(notBackWords(name), detail ? { description: detail } : undefined)
    })
  }

  takeOff()
  const saved = toast(stoppedWords(name), {
    action: {
      label: UNDO,
      onClick: () => {
        if (undone || signedInAs(client) !== by) return
        undone = true
        putBack()
        toast(backWords(name))
        focusUndone(tryAgainRow(item.key))
        // Before the server has answered, the undo waits for the answer (below).
        if (stopId !== null) undoOnServer(stopId)
      },
    },
  })
  new MutationObserver(client, stopTryingOptions()).mutate(stopOf(item)).then(
    (id) => {
      stopId = id
      // Asked for again here too: `show` may have stopped a read that someone else needed, like
      // the one after a call is logged.
      if (undone) undoOnServer(id)
      else askAgain()
    },
    (error) => {
      // After an Undo they are back already, and nothing was saved.
      if (!undone) {
        undone = true
        putBack()
        toast.dismiss(saved)
        const detail = changeDetail(toApiProblem(error))
        toast.error(notStoppedWords(name), detail ? { description: detail } : undefined)
      }
      askAgain()
    },
  )
}
