/**
 * Admin, People: Delete and Restore's calls for the whole page (PLAN-V37 T2-3). The page holds
 * them, so a toast's Undo still works once the row that asked is gone, and the focus moves to
 * where the person went: the Deleted list's toggle after a Delete, their row's Edit after a
 * Restore, the toast's Undo included (DESIGN.md: the focus never falls off the page).
 *
 * The toast hands the focus back to where it came from when it loses it. So Undo lets go of the
 * focus at once, while the Restore goes, and the toast's hand-back is done before the focus moves
 * to their Edit (the review of T2-4).
 */
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useDeletePerson, useRestorePerson, type Person } from '@/api/hooks'
import { toastProblem } from '@/lib/problems'
import { UNDO, deletedWords, restoredWords } from './people-delete-words'

/** The Deleted list's toggle, which takes the focus after a Delete. */
export const DELETED_TOGGLE = { 'data-deleted-toggle': '' } as const

/** Where a row's Edit button is found, to give it the focus after a Restore. */
export function editMark(personId: string): { 'data-edit-person': string } {
  return { 'data-edit-person': personId }
}

/** Where the focus goes once the list has the answer. */
interface FocusTo {
  to: 'deleted' | 'row'
  id: string
}

export interface Deletes {
  /** Deletes them, with the toast's Undo. Resolves once done; rejects (after a toast) if not. */
  remove: (person: Person) => Promise<void>
  /** Restores them, with a toast. Resolves once done; rejects (after a toast) if not. */
  restore: (person: Person) => Promise<void>
}

/** True once the list shows the person where the focus should go. */
function arrived(people: readonly Person[] | undefined, focusTo: FocusTo): boolean {
  const person = people?.find((item) => item.id === focusTo.id)
  if (!person) return false
  return focusTo.to === 'deleted' ? Boolean(person.deleted_at) : !person.deleted_at
}

/**
 * Delete and Restore for the whole page. `people` is the list: the focus moves once it shows the
 * person in their new place, after a closing sheet or box has given its own focus back (that
 * waits a turn too, so this waits one more).
 */
export function useDeletes(people: readonly Person[] | undefined): Deletes {
  const del = useDeletePerson()
  const back = useRestorePerson()
  const [focusTo, setFocusTo] = useState<FocusTo | null>(null)

  useEffect(() => {
    if (!focusTo || !arrived(people, focusTo)) return undefined
    const timer = window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(
        focusTo.to === 'deleted' ? '[data-deleted-toggle]' : `[data-edit-person="${focusTo.id}"]`,
      )
      target?.focus()
      setFocusTo(null)
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [focusTo, people])

  const restore = async (person: Person): Promise<void> => {
    try {
      await back.mutateAsync(person.id)
    } catch (problem) {
      toastProblem(problem)
      throw problem
    }
    toast(restoredWords(person.name))
    setFocusTo({ to: 'row', id: person.id })
  }

  const remove = async (person: Person): Promise<void> => {
    try {
      await del.mutateAsync(person.id)
    } catch (problem) {
      toastProblem(problem)
      throw problem
    }
    toast(deletedWords(person.name), {
      action: {
        label: UNDO,
        onClick: (event) => {
          // The toast hands the focus back to where it came from as it leaves: let it do that
          // now, while Undo works, so it never takes the focus back from their Edit later.
          event.currentTarget.blur()
          restore(person).catch(() => undefined)
        },
      },
    })
    setFocusTo({ to: 'deleted', id: person.id })
  }

  return { remove, restore }
}
