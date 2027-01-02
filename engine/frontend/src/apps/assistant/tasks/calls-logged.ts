/**
 * The planned tasks whose call was logged from the plan (PLAN-V41 T3-9). A call logged leaves its
 * task open in HubSpot, so from then on the task's one button in Plan my day is Done. Nothing is
 * sent by itself: the person presses it. Kept in this tab's memory until the website is opened
 * again, so it still says Done after a look at Call logs and back. It holds HubSpot's task ids only.
 */
let logged: ReadonlySet<string> = new Set()

export function callsLogged(): ReadonlySet<string> {
  return logged
}

/** A call was logged from this task's row in the plan. Gives every one so far. */
export function keepCallLogged(taskId: string): ReadonlySet<string> {
  logged = new Set([...logged, taskId])
  return logged
}
