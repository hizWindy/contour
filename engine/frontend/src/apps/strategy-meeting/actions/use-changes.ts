/**
 * A tick, Mark done, Close this one, Not yet and a tile's button (PLAN-V38 choice 29; DESIGN.md
 * "Act at once, undo after"), as the Tasks page's ticks work (`apps/assistant/tasks/use-changes.ts`):
 *
 * - **At once:** the row leaves every list (`cache.ts`), and a toast names it, with Undo. The
 *   server hears it at once and says where it was made: the toast's second line, like "Done, and
 *   its HubSpot task too." or "Done in Contour HQ only. Its HubSpot task is made when the minutes
 *   are sent.". A change that was so already ("It's done already.") has no Undo.
 * - **Undo** puts the row back at once, and asks the server for the opposite once the change has
 *   gone: Open again for a tick or a close, and the tick or the close again for an Open again.
 * - **A refusal** puts the row back and says why in the server's plain words (PLAN-V15's way):
 *   HubSpot writing off, not your action, a task changed in HubSpot meanwhile, or no network.
 * - **Not yet** takes AI's proof off the row at once. It has no Undo: the proof comes back only
 *   with newer proof (the server's words say so).
 * - **Several at once** ("Close both", "Mark 2 done") come after a confirm. The rows leave at once,
 *   a toast says the server is on it, then what it did, with one Undo for all of them. One it left
 *   as it was comes back to its list, and the page lists why in an Ochre box.
 *
 * Every list, the tiles and the counts are read again once no change is on its way, so a read
 * never brings back a row whose change hasn't been made yet.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { toastProblem } from '@/lib/problems'
import { hideLooks, takeOut } from './cache'
import { changeMany, changeOne, readAgain } from './changes'
import type { Action } from './queries'
import { changedTitle, manyAtOnce, UNDO, type OneChange } from './words'

/** An action a change of several left as it was, and why, in the server's words. */
export interface LeftAsItWas {
  id: string
  what: string
  words: string
}

export interface ActionChanges {
  /** The tick, and Mark done on AI's proof. */
  done: (action: Action) => void
  /** Close this one, for an action a newer one replaces. */
  close: (action: Action) => void
  /** Undo on the Done tab, for a row ticked or closed in this visit. */
  reopen: (action: Action) => void
  /** Not yet, on AI's proof. */
  notYet: (action: Action) => void
  /**
   * A tile's button, once confirmed: the actions by id, with the ones the page knows, for their
   * names. Gives back what it left as it was.
   */
  many: (
    change: 'done' | 'close',
    ids: readonly string[],
    known: ReadonlyMap<string, Action>,
  ) => Promise<LeftAsItWas[]>
}

export interface ChangesSeen {
  /** Rows ticked or closed in this visit: the Done tab shows their Undo. */
  changed?: (ids: readonly string[]) => void
  /** Rows opened again: their Undo goes. */
  reopened?: (ids: readonly string[]) => void
}

/** Changes on their way, by query client: the lists are read again once none is left. */
const onTheirWay = new WeakMap<QueryClient, number>()

/** A change is on its way (a head start's invite too, `use-invite.ts`). */
export function begin(client: QueryClient): void {
  onTheirWay.set(client, (onTheirWay.get(client) ?? 0) + 1)
}

/** A change is answered: once none is left, every list is read again. */
export function end(client: QueryClient): void {
  const left = Math.max(0, (onTheirWay.get(client) ?? 1) - 1)
  onTheirWay.set(client, left)
  if (left === 0) readAgain(client)
}

/** The opposite of a change, for its Undo. */
function opposite(action: Action, change: OneChange): OneChange {
  if (change !== 'reopen') return 'reopen'
  return action.status === 'closed' ? 'close' : 'done'
}

export function useActionChanges(seen: ChangesSeen = {}): ActionChanges {
  const client = useQueryClient()

  const one = (action: Action, change: OneChange): void => {
    const putBack = takeOut(client, [action.id])
    const title = changedTitle(change, action.what)
    const back = opposite(action, change)
    begin(client)
    const sent = changeOne(action.id, change)
    let undone = false
    const undo = (): void => {
      if (undone) return
      undone = true
      putBack()
      if (change === 'reopen') seen.changed?.([action.id])
      else seen.reopened?.([action.id])
      begin(client)
      void sent
        .then(
          (answer) => {
            // So already: there is nothing of ours to put back.
            if (answer.where === 'nothing') return undefined
            return changeOne(action.id, back).then(
              (again) => {
                toast(changedTitle(back, action.what), { description: again.words })
              },
              (error: unknown) => {
                takeOut(client, [action.id])
                toastProblem(error)
              },
            )
          },
          // The change never went: nothing to undo.
          () => undefined,
        )
        .finally(() => {
          end(client)
        })
    }
    const shown = toast(title, { action: { label: UNDO, onClick: undo } })
    void sent
      .then(
        (answer) => {
          if (undone) return
          if (change === 'reopen') seen.reopened?.([action.id])
          else seen.changed?.([action.id])
          toast(title, {
            id: shown,
            description: answer.words,
            action: answer.where === 'nothing' ? undefined : { label: UNDO, onClick: undo },
          })
        },
        (error: unknown) => {
          toast.dismiss(shown)
          if (undone) return
          putBack()
          toastProblem(error)
        },
      )
      .finally(() => {
        end(client)
      })
  }

  const notYet = (action: Action): void => {
    const show = hideLooks(client, action.id)
    begin(client)
    void changeOne(action.id, 'not-yet')
      .then(
        (answer) => {
          toast(answer.words)
        },
        (error: unknown) => {
          show()
          toastProblem(error)
        },
      )
      .finally(() => {
        end(client)
      })
  }

  const many = async (
    change: 'done' | 'close',
    ids: readonly string[],
    known: ReadonlyMap<string, Action>,
  ): Promise<LeftAsItWas[]> => {
    const putBack = takeOut(client, ids)
    begin(client)
    const shown = toast.loading(manyAtOnce(change, ids.length))
    try {
      const answer = await changeMany(change, ids)
      const failed = answer.items.filter((item) => !item.ok)
      putBack(failed.map((item) => item.id))
      const made = answer.items.filter((item) => item.ok)
      seen.changed?.(made.map((item) => item.id))
      // Only what this change made: one so already stays as it was on Undo.
      const ours = made.filter((item) => item.where !== 'nothing').map((item) => item.id)
      let undone = false
      const undo = (): void => {
        if (undone) return
        undone = true
        putBack(ours)
        seen.reopened?.(ours)
        begin(client)
        void changeMany('reopen', ours)
          .then(
            (again) => {
              toast(again.words)
            },
            (error: unknown) => {
              takeOut(client, ours)
              toastProblem(error)
            },
          )
          .finally(() => {
            end(client)
          })
      }
      const options = {
        id: shown,
        action: ours.length > 0 ? { label: UNDO, onClick: undo } : undefined,
      }
      if (failed.length > 0) toast.warning(answer.words, options)
      else toast.message(answer.words, options)
      return failed.map((item) => ({
        id: item.id,
        what: known.get(item.id)?.what ?? item.action?.what ?? '',
        words: item.words,
      }))
    } catch (error) {
      toast.dismiss(shown)
      putBack()
      toastProblem(error)
      return []
    } finally {
      end(client)
    }
  }

  return {
    done: (action) => {
      one(action, 'done')
    },
    close: (action) => {
      one(action, 'close')
    },
    reopen: (action) => {
      one(action, 'reopen')
    },
    notYet,
    many,
  }
}
