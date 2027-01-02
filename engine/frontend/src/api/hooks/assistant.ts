/**
 * The Assistant's requests (PLAN-V22, the contract parts 1 to 3). They load with the Assistant's
 * pages, its Home card and the voice bar, never in the first visit, so this file isn't in
 * `index.ts`.
 *
 * - **The command step** (T1-1): one thing a rep said or typed, read into one action. It writes
 *   nothing and sends nothing: the review card does that (T3-3).
 * - **Today** (T1-3): the rep's tasks, meetings, calls to confirm and quiet deals. The server keeps
 *   the tasks it read from HubSpot for 5 minutes a person, so opening Today again costs HubSpot
 *   nothing. Sync (`fresh=true`) reads them again, at most once a minute a person.
 * - **A task done, or open again** (T1-4): each at once, in HubSpot. Undo is the reopen.
 * - **Not now on a deal's line** (PLAN-V29 T5-6): hidden from my Today for 7 days. Undo shows it.
 * - **Tasks** (PLAN-V33 T3-2 and T3-3): one view's open tasks of any date and Done lately, kept by
 *   the server for 5 minutes a view; one task's side panel; and Move it to, whose Undo sends the
 *   old due time back.
 * - **Plan my day** (PLAN-V41 T3-5): my plan for today, free to read, and "Plan the rest of my
 *   day", which makes one in the background.
 */
import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../client'
import { queryKeys } from '../query'
import type {
  AssistantCommand,
  AssistantCommandIn,
  AssistantResearch,
  AssistantResearchIn,
  AssistantResearchStarted,
  AssistantTaskMoved,
  AssistantTaskMoveIn,
  AssistantTaskPanel,
  AssistantTasks,
  DealNotNowOut,
  MyDayPlan,
  TasksView,
  Today,
} from '../types'

/** What the command would do, or the `ApiProblem` (409 `assistant_off`, 429, 503 and the rest). */
export async function readCommand(
  body: AssistantCommandIn,
  signal?: AbortSignal,
): Promise<AssistantCommand> {
  return unwrap(await api.POST('/companies/assistant/command', { body, signal }))
}

// --- Research (PLAN-V27 T4-2) --------------------------------------------------------------------

/**
 * What we know of one company the research card has settled, free: the choice picked
 * (`companyKey`) or a new company. `said` is always the rep's words as heard, never a choice's
 * HubSpot name, so HubSpot's spelling stays out of Claude.
 */
export async function readResearch(
  said: string,
  companyKey: string | null,
  signal?: AbortSignal,
): Promise<AssistantResearch> {
  return unwrap(
    await api.GET('/companies/assistant/research', {
      params: { query: { name: said, ...(companyKey ? { company_key: companyKey } : {}) } },
      signal,
    }),
  )
}

/**
 * Starts a research of one company (a Lead Finder run) in the background, with the card's key, so a
 * double press starts one. Answers its run id at once, or the `ApiProblem` (403, 409, 422, 503).
 */
export async function startResearch(
  body: AssistantResearchIn,
  key: string,
): Promise<AssistantResearchStarted> {
  return unwrap(
    await api.POST('/companies/assistant/research', {
      body,
      params: { header: { 'idempotency-key': key } },
    }),
  )
}

// --- Today ---------------------------------------------------------------------------------------

/**
 * Today's answer. Its key sits here, under Companies' (the API is Companies'), and not in
 * `query.ts`, which is in the first visit.
 */
export function todayKey() {
  return [...queryKeys.companies.all, 'assistant', 'today'] as const
}

export function todayQueryOptions() {
  return queryOptions({
    queryKey: todayKey(),
    queryFn: async ({ signal }): Promise<Today> =>
      unwrap(await api.GET('/companies/assistant/today', { signal })),
  })
}

/** Today: the server's 5-minute copy of the tasks, and the rest from our HubSpot copy. */
export function useToday(enabled = true) {
  return useQuery({ ...todayQueryOptions(), enabled })
}

/**
 * After a change that adds or clears one of a project's Today items (PLAN-V35 T1-4), like a claim
 * approved: Today and Home's "Needs you today" ask again, so the item goes at once. Both reads
 * are free (our own tables, and the server's 5-minute copy of the tasks).
 */
export function todayItemsChanged(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: todayKey() })
  void client.invalidateQueries({ queryKey: queryKeys.today.items() })
}

/** Sync: the tasks read from HubSpot again, and Today on screen with them. */
export async function readTodayAgain(client: QueryClient): Promise<Today> {
  const today = unwrap(
    await api.GET('/companies/assistant/today', { params: { query: { fresh: true } } }),
  )
  client.setQueryData(todayKey(), today)
  return today
}

// --- Tasks (PLAN-V33 T3-2 and T3-3) ---------------------------------------------------------------

/**
 * Every view of the Tasks page: a change made here (Done, Open again, Move it to) reads them all
 * again. A task's panel has a key of its own (`taskPanelKey`), outside this one, so reading the
 * lists again never reads HubSpot for an open panel too.
 */
export function tasksKey() {
  return [...queryKeys.companies.all, 'assistant', 'tasks'] as const
}

export function tasksListKey(view: TasksView) {
  return [...tasksKey(), view] as const
}

export function tasksQueryOptions(view: TasksView) {
  return queryOptions({
    queryKey: tasksListKey(view),
    queryFn: async ({ signal }): Promise<AssistantTasks> =>
      unwrap(await api.GET('/companies/assistant/tasks', { params: { query: { view } }, signal })),
  })
}

/** One view: the server's 5-minute copy of HubSpot's tasks (Sync reads them again). */
export function useTasks(view: TasksView, enabled = true) {
  return useQuery({ ...tasksQueryOptions(view), enabled })
}

/** Sync: the view read from HubSpot again (at most once a minute a view), and on screen with it. */
export async function readTasksAgain(
  client: QueryClient,
  view: TasksView,
): Promise<AssistantTasks> {
  const tasks = unwrap(
    await api.GET('/companies/assistant/tasks', { params: { query: { view, fresh: true } } }),
  )
  client.setQueryData(tasksListKey(view), tasks)
  return tasks
}

export function taskPanelKey(taskId: string) {
  return [...queryKeys.companies.all, 'assistant', 'task', taskId] as const
}

export function taskPanelQueryOptions(taskId: string) {
  return queryOptions({
    queryKey: taskPanelKey(taskId),
    queryFn: async ({ signal }): Promise<AssistantTaskPanel> =>
      unwrap(
        await api.GET('/companies/assistant/tasks/{task_id}', {
          params: { path: { task_id: taskId } },
          signal,
        }),
      ),
  })
}

/** One task's side panel: its note, read from HubSpot just now, and our copy's facts. */
export function useTaskPanel(taskId: string | null) {
  return useQuery({ ...taskPanelQueryOptions(taskId ?? ''), enabled: taskId !== null })
}

/**
 * Move it to: the task is due at 9:00 am on `day`, Melbourne time; or, for Undo, at `due_at`
 * exactly (the move's `old_due_at`). Answers the task in its new group, or the `ApiProblem`.
 */
export async function moveTask(
  taskId: string,
  body: AssistantTaskMoveIn,
): Promise<AssistantTaskMoved> {
  return unwrap(
    await api.POST('/companies/assistant/tasks/{task_id}/move', {
      params: { path: { task_id: taskId } },
      body,
    }),
  )
}

/** Ticks my HubSpot task done (204), or the `ApiProblem`. */
export async function tickTaskDone(taskId: string): Promise<void> {
  unwrap(
    await api.POST('/companies/assistant/tasks/{task_id}/done', {
      params: { path: { task_id: taskId } },
    }),
  )
}

/** Opens my HubSpot task again, the Undo of Done (204), or the `ApiProblem`. */
export async function reopenTask(taskId: string): Promise<void> {
  unwrap(
    await api.POST('/companies/assistant/tasks/{task_id}/reopen', {
      params: { path: { task_id: taskId } },
    }),
  )
}

// --- Plan my day (PLAN-V41 T3-5) -----------------------------------------------------------------

/** My plan for today. Outside `tasksKey`: a list read again and the plan are two reads. */
export function dayPlanKey() {
  return [...queryKeys.companies.all, 'assistant', 'day-plan'] as const
}

/** How often the plan is read while one is being made. */
const PLAN_POLL_MS = 2000

/** When to read the plan again by itself: every 2 seconds while one is made, slower as reads fail. */
export function dayPlanPollMs(
  state: MyDayPlan['state'] | undefined,
  failures: number,
): number | false {
  if (state !== 'making') return false
  return Math.min(PLAN_POLL_MS * 2 ** Math.max(0, failures), 30_000)
}

export function dayPlanQueryOptions() {
  return queryOptions({
    queryKey: dayPlanKey(),
    queryFn: async ({ signal }): Promise<MyDayPlan> =>
      unwrap(await api.GET('/companies/day-plan', { signal })),
  })
}

/** My plan for today: our own tables only, so reading it asks HubSpot, Outlook and AI nothing. */
export function useDayPlan(enabled = true) {
  return useQuery({
    ...dayPlanQueryOptions(),
    enabled,
    refetchInterval: (query) =>
      dayPlanPollMs(query.state.data?.state, query.state.fetchFailureCount),
  })
}

/**
 * "Plan the rest of my day": starts a plan from now, and answers at once with the state `making`
 * (one already being made is the answer too), or the `ApiProblem` (409 `day_plan_limit`,
 * `day_plan_day_over` and the rest).
 */
export async function planRestOfDay(client: QueryClient): Promise<MyDayPlan> {
  await client.cancelQueries({ queryKey: dayPlanKey() })
  const plan = unwrap(await api.POST('/companies/day-plan'))
  client.setQueryData(dayPlanKey(), plan)
  return plan
}

// --- Not now on a deal's line (PLAN-V29 T5-6, choice 37) -----------------------------------------

/** Hides a deal's line in Today for 7 days, for me only. Free: nothing goes to HubSpot. */
export async function hideDealStep(dealId: string): Promise<DealNotNowOut> {
  return unwrap(
    await api.POST('/companies/assistant/today/deals/{deal_id}/not-now', {
      params: { path: { deal_id: dealId } },
    }),
  )
}

/** Shows the line again, the Undo of Not now (204), or the `ApiProblem`. */
export async function showDealStepAgain(dealId: string): Promise<void> {
  unwrap(
    await api.DELETE('/companies/assistant/today/deals/{deal_id}/not-now', {
      params: { path: { deal_id: dealId } },
    }),
  )
}
