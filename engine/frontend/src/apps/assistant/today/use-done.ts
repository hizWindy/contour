/**
 * Done on a task (PLAN-V22 choice 7; DESIGN.md "Act at once, undo after"): the row leaves at once
 * (it fades out in 150ms) and a toast says so, with Undo. HubSpot hears it at once
 * (`POST /tasks/{id}/done`). If HubSpot says no, the row comes back and a toast says why, in a
 * task's own words. Undo opens the task again (`POST /tasks/{id}/reopen`): the row comes back at
 * once, and if HubSpot says no, it leaves again and a toast says why.
 *
 * It is the Tasks page's own Done (PLAN-V33 T3-4, `tasks/use-changes.ts`), with Today's words for
 * a task gone from HubSpot. Each change is made at once on Today's answer in the cache, so the
 * Home card's counts follow it, and on the Tasks page's lists and panel too. A read on its way is
 * stopped first, so it can't put back what was just changed, and Today and Tasks are read again
 * once HubSpot has the change (the server shows it at once).
 */
import type { TodayTask } from '@/api/types'
import { useTaskChanges } from '../tasks/use-changes'
import { TASK_GONE } from './words'

/**
 * Done for a task: at once, with Undo. A task no longer on Today sends nothing. `row`: the row it
 * was pressed on, if any, for the focus after an Undo.
 */
export function useTaskDone(): (task: TodayTask, row?: string | null) => void {
  return useTaskChanges(TASK_GONE).done
}
