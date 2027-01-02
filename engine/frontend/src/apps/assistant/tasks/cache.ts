/**
 * A change to a task, made at once on every copy of it the website holds (DESIGN.md "Act at once,
 * undo after"): each view of the Tasks page (Mine, My team, Assigned by me), my plan for today
 * (`plan-my-day.tsx`), Today's answer (so Today and Home's "Needs you today" follow it) and the
 * task's side panel. Each change gives back how to put it back, for a refusal from HubSpot or an
 * Undo. It puts back only what it changed, task by task, so two changes made close together never
 * undo each other.
 *
 * - **Done:** the task leaves every list of open tasks and Today, and comes first in Mine's Done
 *   lately.
 * - **Open again:** it leaves Done lately and comes back to its group in Mine, in its place.
 * - **Move it to:** it takes its new day and group on every list, and on Today (or leaves Today,
 *   whose tasks are those due in the next 7 days).
 * - **In my plan** (PLAN-V41 T3-5) a task keeps its place, so the day still reads as it went: it
 *   says it is done, or moved to a later day.
 *
 * A read on its way is stopped first, so it can't put back what was just changed. The server shows
 * each change at once, so once HubSpot has it, every list, Today and what we promised are read again
 * (`readAgain`). A task's panel isn't read again: it is open for one task, and reads HubSpot.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { dayPlanKey, taskPanelKey, tasksKey, tasksListKey, todayKey } from '@/api/hooks/assistant'
import { promisesKey } from '@/api/hooks/promises'
import type {
  AssistantTaskItem,
  AssistantTaskPanel,
  AssistantTasks,
  MyDayPlan,
  PlannedTask,
  Today,
  TodayTask,
} from '@/api/types'
import { addDays } from '@/lib/due-date'
import { inPlan, plannedTasks } from './plan'
import { dueAtOf, groupOn, placeTask } from './rows'

/** Puts back what a change did. */
export type Revert = () => void

export interface Change {
  /** The task was there to change: open for a Done or a Move, done for an Open again. */
  found: boolean
  revert: Revert
}

/** Today lists the tasks due up to 7 days on (as its server's `SOON_DAYS`). */
const TODAY_SOON_DAYS = 7

/** Each list of tasks the cache holds, with its key. */
function lists(client: QueryClient): [QueryKey, AssistantTasks][] {
  return client
    .getQueriesData<AssistantTasks>({ queryKey: tasksKey() })
    .filter((entry): entry is [QueryKey, AssistantTasks] => entry[1] !== undefined)
}

/**
 * Stops the reads on their way, so none puts back what was just changed. Only a list that has an
 * answer: a first read stopped would leave its page waiting.
 */
function stopReads(client: QueryClient): void {
  const answered = {
    predicate: (query: { state: { data: unknown } }) => query.state.data !== undefined,
  }
  void client.cancelQueries({ queryKey: tasksKey(), ...answered })
  void client.cancelQueries({ queryKey: todayKey(), ...answered })
  void client.cancelQueries({ queryKey: dayPlanKey(), ...answered })
}

function update(
  client: QueryClient,
  key: QueryKey,
  change: (data: AssistantTasks) => AssistantTasks,
) {
  const data = client.getQueryData<AssistantTasks>(key)
  if (data) client.setQueryData<AssistantTasks>(key, change(data))
}

function withoutTask<T extends { id: string }>(items: readonly T[], id: string): T[] {
  return items.filter((one) => one.id !== id)
}

function insertAt<T extends { id: string }>(items: readonly T[], item: T, index: number): T[] {
  if (items.some((one) => one.id === item.id)) return [...items]
  const next = [...items]
  next.splice(Math.min(index, next.length), 0, item)
  return next
}

/** The task as Done lately shows it. */
function doneCopy(task: AssistantTaskItem, now: string): AssistantTaskItem {
  return { ...task, group: 'done', done_at: now, status: 'COMPLETED' }
}

/** The task open again, in the group its due day puts it in. */
function openCopy(task: AssistantTaskItem, today: string): AssistantTaskItem {
  return { ...task, group: groupOn(task.due, today), done_at: null }
}

/** The task due at 9:00 am on `day`, in that day's group. */
function movedCopy(task: AssistantTaskItem, day: string, today: string): AssistantTaskItem {
  return { ...task, due: day, due_at: dueAtOf(day), group: groupOn(day, today) }
}

function panelOf(client: QueryClient, taskId: string): AssistantTaskPanel | undefined {
  return client.getQueryData<AssistantTaskPanel>(taskPanelKey(taskId))
}

/** Sets the panel's task, when its panel was read. */
function setPanelTask(client: QueryClient, task: AssistantTaskItem): void {
  const panel = panelOf(client, task.id)
  if (panel) client.setQueryData<AssistantTaskPanel>(taskPanelKey(task.id), { ...panel, task })
}

/**
 * Says in my plan what has happened to a task, and how to put it back. Null: it isn't in the plan,
 * or that is what the plan says already.
 */
function markInPlan(
  client: QueryClient,
  taskId: string,
  state: PlannedTask['state'],
): Revert | null {
  const plan = client.getQueryData<MyDayPlan>(dayPlanKey())
  const old = plan && plannedTasks(plan).find((task) => task.id === taskId)
  if (!plan || !old || old.state === state) return null
  client.setQueryData<MyDayPlan>(dayPlanKey(), inPlan(plan, taskId, state))
  return () => {
    const now = client.getQueryData<MyDayPlan>(dayPlanKey())
    if (now) client.setQueryData<MyDayPlan>(dayPlanKey(), inPlan(now, taskId, old.state))
  }
}

/** Takes the task off Today, and says how to put it back where it was. Null: it wasn't there. */
function takeFromToday(client: QueryClient, taskId: string): Revert | null {
  const today = client.getQueryData<Today>(todayKey())
  const index = today ? today.tasks.findIndex((one) => one.id === taskId) : -1
  const old = today?.tasks[index]
  if (!today || !old) return null
  client.setQueryData<Today>(todayKey(), {
    ...today,
    tasks: today.tasks.filter((one) => one.id !== taskId),
  })
  return () => {
    const now = client.getQueryData<Today>(todayKey())
    if (now)
      client.setQueryData<Today>(todayKey(), { ...now, tasks: insertAt(now.tasks, old, index) })
  }
}

/** The task as Today shows it after a move to `day`, or null when Today doesn't list that day. */
function todayMoved(task: TodayTask, day: string, today: string): TodayTask | null {
  if (day > addDays(today, TODAY_SOON_DAYS)) return null
  const group = day < today ? 'overdue' : day === today ? 'today' : 'soon'
  return { ...task, due: day, due_at: dueAtOf(day), group, overdue: group === 'overdue' }
}

/** The task the lists hold, open or done, or null. */
export function listedTask(client: QueryClient, taskId: string): AssistantTaskItem | null {
  for (const [, data] of lists(client)) {
    const found =
      data.tasks.find((one) => one.id === taskId) ?? data.done.find((one) => one.id === taskId)
    if (found) return found
  }
  return null
}

/**
 * Done: off every list of open tasks and Today at once, and first in Mine's Done lately. Found
 * only while the task shows open somewhere, so a second D on the same task sends nothing.
 */
export function markDone(
  client: QueryClient,
  taskId: string,
  now: string = new Date().toISOString(),
): Change {
  stopReads(client)
  const reverts: Revert[] = []
  let item: AssistantTaskItem | null = null
  for (const [key, data] of lists(client)) {
    const index = data.tasks.findIndex((one) => one.id === taskId)
    const old = data.tasks[index]
    if (!old) continue
    item ??= old
    client.setQueryData<AssistantTasks>(key, { ...data, tasks: withoutTask(data.tasks, taskId) })
    reverts.push(() => {
      update(client, key, (now) => ({ ...now, tasks: insertAt(now.tasks, old, index) }))
    })
  }
  const fromToday = takeFromToday(client, taskId)
  if (fromToday) reverts.push(fromToday)
  const planned = markInPlan(client, taskId, 'done')
  if (planned) reverts.push(planned)
  const panel = panelOf(client, taskId)
  if (panel && panel.task.done_at === null) {
    item ??= panel.task
    setPanelTask(client, doneCopy(panel.task, now))
    reverts.push(() => {
      setPanelTask(client, panel.task)
    })
  }
  // Done lately is Mine's: my own task, which is the only kind a Done can change.
  const mineKey = tasksListKey('mine')
  const mine = client.getQueryData<AssistantTasks>(mineKey)
  if (item?.can_change && mine && !mine.done.some((one) => one.id === taskId)) {
    client.setQueryData<AssistantTasks>(mineKey, {
      ...mine,
      done: [doneCopy(item, now), ...mine.done],
    })
    reverts.push(() => {
      update(client, mineKey, (now) => ({ ...now, done: withoutTask(now.done, taskId) }))
    })
  }
  return {
    found: reverts.length > 0,
    revert: () => {
      stopReads(client)
      for (const revert of reverts) revert()
    },
  }
}

/** Open again: off Done lately at once, and back in its group in Mine. */
export function markOpen(
  client: QueryClient,
  task: Pick<AssistantTaskItem, 'id'>,
  today: string,
): Change {
  stopReads(client)
  const reverts: Revert[] = []
  for (const [key, data] of lists(client)) {
    const index = data.done.findIndex((one) => one.id === task.id)
    const old = data.done[index]
    if (!old) continue
    client.setQueryData<AssistantTasks>(key, {
      ...data,
      done: withoutTask(data.done, task.id),
      tasks: placeTask(data.tasks, openCopy(old, today)),
    })
    reverts.push(() => {
      update(client, key, (now) => ({
        ...now,
        tasks: withoutTask(now.tasks, task.id),
        done: insertAt(now.done, old, index),
      }))
    })
  }
  const planned = markInPlan(client, task.id, 'open')
  if (planned) reverts.push(planned)
  const panel = panelOf(client, task.id)
  if (panel && panel.task.done_at !== null) {
    setPanelTask(client, openCopy(panel.task, today))
    reverts.push(() => {
      setPanelTask(client, panel.task)
    })
  }
  return {
    found: reverts.length > 0,
    revert: () => {
      stopReads(client)
      for (const revert of reverts) revert()
    },
  }
}

/** Move it to: the task's new day and group at once, on every list, its panel and Today. */
export function markMoved(client: QueryClient, taskId: string, day: string, today: string): Change {
  stopReads(client)
  const reverts: Revert[] = []
  for (const [key, data] of lists(client)) {
    const index = data.tasks.findIndex((one) => one.id === taskId)
    const old = data.tasks[index]
    if (!old) continue
    client.setQueryData<AssistantTasks>(key, {
      ...data,
      tasks: placeTask(data.tasks, movedCopy(old, day, today)),
    })
    reverts.push(() => {
      update(client, key, (now) => ({
        ...now,
        tasks: insertAt(withoutTask(now.tasks, taskId), old, index),
      }))
    })
  }
  const todayNow = client.getQueryData<Today>(todayKey())
  const todayIndex = todayNow ? todayNow.tasks.findIndex((one) => one.id === taskId) : -1
  const todayOld = todayNow?.tasks[todayIndex]
  if (todayNow && todayOld) {
    const moved = todayMoved(todayOld, day, today)
    client.setQueryData<Today>(todayKey(), {
      ...todayNow,
      tasks: moved
        ? todayNow.tasks.map((one) => (one.id === taskId ? moved : one))
        : withoutTask(todayNow.tasks, taskId),
    })
    reverts.push(() => {
      const now = client.getQueryData<Today>(todayKey())
      if (!now) return
      client.setQueryData<Today>(todayKey(), {
        ...now,
        tasks: insertAt(withoutTask(now.tasks, taskId), todayOld, todayIndex),
      })
    })
  }
  const planned = markInPlan(client, taskId, day > today ? 'moved' : 'open')
  if (planned) reverts.push(planned)
  const panel = panelOf(client, taskId)
  if (panel && panel.task.done_at === null) {
    setPanelTask(client, movedCopy(panel.task, day, today))
    reverts.push(() => {
      setPanelTask(client, panel.task)
    })
  }
  return {
    found: reverts.length > 0,
    revert: () => {
      stopReads(client)
      for (const revert of reverts) revert()
    },
  }
}

/** The task as the server says it is after a move: in its place on every list, and its panel. */
export function placeMoved(client: QueryClient, task: AssistantTaskItem): void {
  for (const [key, data] of lists(client)) {
    if (!data.tasks.some((one) => one.id === task.id)) continue
    client.setQueryData<AssistantTasks>(key, { ...data, tasks: placeTask(data.tasks, task) })
  }
  setPanelTask(client, task)
}

/** A task gone from HubSpot: off every list, my plan and Today. */
export function forget(client: QueryClient, taskId: string): void {
  stopReads(client)
  for (const [key, data] of lists(client)) {
    client.setQueryData<AssistantTasks>(key, {
      ...data,
      tasks: withoutTask(data.tasks, taskId),
      done: withoutTask(data.done, taskId),
    })
  }
  takeFromToday(client, taskId)
  const plan = client.getQueryData<MyDayPlan>(dayPlanKey())
  if (plan) client.setQueryData<MyDayPlan>(dayPlanKey(), inPlan(plan, taskId, null))
}

/**
 * Once HubSpot has a change: every view of Tasks, my plan, and Today, read again. What we promised
 * too: a promise says "Looks done" once its task is (PLAN-V41 T3-9), on a meeting's row opened
 * before the Done as well.
 */
export function readAgain(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: tasksKey() })
  void client.invalidateQueries({ queryKey: dayPlanKey() })
  void client.invalidateQueries({ queryKey: todayKey() })
  void client.invalidateQueries({ queryKey: promisesKey() })
}
