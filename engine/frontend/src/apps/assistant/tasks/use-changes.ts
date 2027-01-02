/**
 * Done, Open again and Move it to (PLAN-V33 T3-4, choices 18 and 19; DESIGN.md "Act at once, undo
 * after"): each shows at once, on every copy of the task the website holds (`cache.ts`), and a
 * toast says so, with Undo. HubSpot hears it at once. If HubSpot says no, the task goes back where
 * it was and a toast says why, in a task's own words.
 *
 * - **Done** (`POST /tasks/{id}/done`, as on Today): Undo opens the task again (`/reopen`).
 * - **Open again** (`/reopen`), for a task in Done lately: Undo ticks it done again.
 * - **Move it to** (`POST /tasks/{id}/move` with the day): the toast says "Moved to Wednesday 9
 *   Dec." at once. Undo sends the old due time back, exactly as the server gave it
 *   (`old_due_at`). A task that had no due date has no Undo: HubSpot's due date can't be taken
 *   away again from here. When HubSpot had that day already, nothing was sent, and the toast says
 *   the server's words ("It's due Wednesday 9 Dec already.").
 *
 * Today's Done is this one too (`today/use-done.ts`), with Today's words for a task that has gone
 * from HubSpot. Only your own task can change: the buttons show only on it, and the server says
 * no to any other (`not_your_task`).
 */
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import { moveTask, reopenTask, tickTaskDone } from '@/api/hooks/assistant'
import type { AssistantTaskItem } from '@/api/types'
import { platformAdminAsker, usePlatformAdminName } from '@/auth/can'
import { weekdayOf } from '@/lib/due-date'
import { formatShortDate, melbourneDate } from '@/lib/format'
import { focusUndone, leaveMessage } from '@/lib/message-focus'
import { changeDetail } from '@/lib/problems'
import {
  doneWords,
  noLinkWords,
  NOT_YOUR_TASK,
  OPEN_AGAIN as OPEN_AGAIN_TOAST,
  STILL_DONE,
  STILL_OPEN,
  TASK_WRITING_OFF,
  UNDO,
} from '../today/words'
import { forget, markDone, markMoved, markOpen, placeMoved, readAgain } from './cache'
import {
  longDayWords,
  movedBackWords,
  movedWords,
  NOT_MOVED,
  NOT_MOVED_BACK,
  TASK_GONE,
  WRITING_OFF_MOVE,
  WRITING_OFF_OPEN,
} from './words'

/** The change HubSpot was asked for: a task ticked done, opened again, or moved. */
export type TaskChangeKind = 'done' | 'open' | 'move'

const WRITING_OFF: Readonly<Record<TaskChangeKind, string>> = {
  done: TASK_WRITING_OFF,
  open: WRITING_OFF_OPEN,
  move: WRITING_OFF_MOVE,
}

/** Why a task's change didn't go: a task's own words for its codes, else the server's. */
export function taskProblemWords(
  error: unknown,
  admin: string,
  gone: string = TASK_GONE,
  kind: TaskChangeKind = 'done',
): string {
  const problem = toApiProblem(error)
  switch (problem.code) {
    case 'hubspot_writing_off':
      return WRITING_OFF[kind]
    case 'no_hubspot_link':
      return noLinkWords(admin)
    case 'not_your_task':
      return NOT_YOUR_TASK
    case 'task_not_found':
      return gone
    default: {
      const detail = changeDetail(problem)
      return detail ? `${problem.title}. ${detail}` : problem.title
    }
  }
}

/** "Wednesday 9 Dec" ("9 Dec 2027" in another year), as the server's toast says a day. */
export function longDay(day: string, today: string = melbourneDate()): string {
  return longDayWords(weekdayOf(day), formatShortDate(day, today))
}

/** A task the page knows: its id, and its subject for the toast. */
export type TaskRef = Pick<AssistantTaskItem, 'id' | 'subject'>

/** A task to move: with its due time, as there is no Undo for a task that had none. */
export type MovingTask = TaskRef & Pick<AssistantTaskItem, 'due_at'>

/** Each takes the row it was made on (`data-row`), if any: an Undo puts the focus back on it. */
export interface TaskChanges {
  /** Done, for a task that shows open. */
  done: (task: TaskRef, row?: string | null) => void
  /** Open again, for a task in Done lately. */
  openAgain: (task: TaskRef, row?: string | null) => void
  /** Move it to `day` (YYYY-MM-DD, today or later), for an open task. */
  move: (task: MovingTask, day: string, row?: string | null) => void
}

/** After an Undo: back to the row the change was made on, or to what had the focus before. */
function backTo(row: string | null | undefined): void {
  if (row) focusUndone(`[data-row="${CSS.escape(row)}"]`)
  else leaveMessage()
}

/**
 * The three changes, each at once with Undo. `gone` is what the toast says when the task has gone
 * from HubSpot (Today's words name Today).
 */
export function useTaskChanges(gone: string = TASK_GONE): TaskChanges {
  const client = useQueryClient()
  const admin = platformAdminAsker(usePlatformAdminName())
  const why = (error: unknown, kind: TaskChangeKind): string =>
    taskProblemWords(error, admin, gone, kind)
  const isGone = (error: unknown): boolean => toApiProblem(error).code === 'task_not_found'
  const forgotten = (taskId: string): void => {
    // Gone from HubSpot: it stays off every list, which are read again.
    forget(client, taskId)
    readAgain(client)
    toast(gone)
  }

  const done = (task: TaskRef, row?: string | null): void => {
    const change = markDone(client, task.id)
    if (!change.found) return
    const sent = tickTaskDone(task.id)
    let undone = false
    const undo = (): void => {
      if (undone) return
      undone = true
      change.revert()
      backTo(row)
      sent.then(
        () =>
          reopenTask(task.id).then(
            () => {
              toast(OPEN_AGAIN_TOAST)
              readAgain(client)
            },
            (error: unknown) => {
              markDone(client, task.id)
              toast.error(STILL_DONE, { description: why(error, 'open') })
            },
          ),
        // The Done never went, so the task is still open: nothing to undo in HubSpot.
        () => undefined,
      )
    }
    const shown = toast(doneWords(task.subject), { action: { label: UNDO, onClick: undo } })
    sent.then(
      () => {
        readAgain(client)
      },
      (error: unknown) => {
        toast.dismiss(shown)
        if (undone) return
        if (isGone(error)) {
          forgotten(task.id)
          return
        }
        change.revert()
        toast.error(STILL_OPEN, { description: why(error, 'done') })
      },
    )
  }

  const openAgain = (task: TaskRef, row?: string | null): void => {
    const change = markOpen(client, task, melbourneDate())
    if (!change.found) return
    const sent = reopenTask(task.id)
    let undone = false
    const undo = (): void => {
      if (undone) return
      undone = true
      change.revert()
      backTo(row)
      sent.then(
        () =>
          tickTaskDone(task.id).then(
            () => {
              toast(doneWords(task.subject))
              readAgain(client)
            },
            (error: unknown) => {
              markOpen(client, task, melbourneDate())
              toast.error(STILL_OPEN, { description: why(error, 'done') })
            },
          ),
        // It never opened again: it is still done, as Undo wants.
        () => undefined,
      )
    }
    const shown = toast(OPEN_AGAIN_TOAST, { action: { label: UNDO, onClick: undo } })
    sent.then(
      () => {
        readAgain(client)
      },
      (error: unknown) => {
        toast.dismiss(shown)
        if (undone) return
        if (isGone(error)) {
          forgotten(task.id)
          return
        }
        change.revert()
        toast.error(STILL_DONE, { description: why(error, 'open') })
      },
    )
  }

  const move = (task: MovingTask, day: string, row?: string | null): void => {
    const change = markMoved(client, task.id, day, melbourneDate())
    if (!change.found) return
    const sent = moveTask(task.id, { day })
    let undone = false
    const undo = (): void => {
      if (undone) return
      undone = true
      change.revert()
      backTo(row)
      sent.then(
        (moved) => {
          // Nothing was sent, or it had no due date to put back.
          const back = moved.old_due_at
          if (!moved.changed || back === null) return
          moveTask(task.id, { due_at: back }).then(
            () => {
              toast(movedBackWords(longDay(melbourneDate(back))))
              readAgain(client)
            },
            (error: unknown) => {
              markMoved(client, task.id, day, melbourneDate())
              toast.error(NOT_MOVED_BACK, { description: why(error, 'move') })
            },
          )
        },
        // The move never went: the task is still where it was.
        () => undefined,
      )
    }
    // HubSpot's due date can't be taken away from here: a task that had none has no Undo.
    const shown = toast(
      movedWords(longDay(day)),
      task.due_at ? { action: { label: UNDO, onClick: undo } } : undefined,
    )
    sent.then(
      (moved) => {
        if (!undone) {
          placeMoved(client, moved.task)
          if (!moved.changed) {
            // HubSpot had that day already: nothing was sent, so there is nothing to undo.
            toast.dismiss(shown)
            toast(moved.sentence)
          }
        }
        readAgain(client)
      },
      (error: unknown) => {
        toast.dismiss(shown)
        if (undone) return
        if (isGone(error)) {
          forgotten(task.id)
          return
        }
        change.revert()
        toast.error(NOT_MOVED, { description: why(error, 'move') })
      },
    )
  }

  return { done, openAgain, move }
}
