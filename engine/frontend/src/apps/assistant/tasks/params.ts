/**
 * The Tasks page's address (PLAN-V33 T3-4): whose tasks (`view`: Mine is the default, so it is left
 * out), the types picked (`type`, once for each) and the words searched (`q`). Back and a link keep
 * them. An address that asks for something unknown gets the default, never an error.
 *
 *     /assistant/tasks?view=team&type=call&type=email&q=northwind
 */
import type { TaskKind, TasksView } from '@/api/types'
import { TASKS_PATH } from '../paths'
import { KINDS } from './rows'

export const VIEWS: readonly TasksView[] = ['mine', 'team', 'assigned']

export interface TasksAddress {
  view: TasksView
  /** The types picked, in the filters' order. None: every type. */
  kinds: TaskKind[]
  q: string
}

function isView(value: string | null): value is TasksView {
  return VIEWS.some((view) => view === value)
}

export function readTasks(params: URLSearchParams): TasksAddress {
  const view = params.get('view')
  const asked = params.getAll('type')
  return {
    view: isView(view) ? view : 'mine',
    kinds: KINDS.filter((kind) => asked.includes(kind)),
    q: params.get('q') ?? '',
  }
}

export function writeTasks(
  params: URLSearchParams,
  changes: Partial<TasksAddress>,
): URLSearchParams {
  const now = { ...readTasks(params), ...changes }
  const next = new URLSearchParams(params)
  if (now.view === 'mine') next.delete('view')
  else next.set('view', now.view)
  next.delete('type')
  for (const kind of KINDS) {
    if (now.kinds.includes(kind)) next.append('type', kind)
  }
  const q = searchOf(now.q)
  if (q === '') next.delete('q')
  else next.set('q', q)
  return next
}

/** The words searched as the address keeps them: only spaces is no search. */
export function searchOf(q: string): string {
  return q.trim() === '' ? '' : q
}

/** The page, on one view: `/assistant/tasks`, or `/assistant/tasks?view=team`. */
export function tasksHref(view: TasksView = 'mine'): string {
  return view === 'mine' ? TASKS_PATH : `${TASKS_PATH}?view=${view}`
}
