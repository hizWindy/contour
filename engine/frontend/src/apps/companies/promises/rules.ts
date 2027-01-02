/**
 * What the promises work out from the server's list (PLAN-V41 T3-3): a list with one gone or back,
 * and the task "Make it a task" starts with. Plain code, so each rule is tested without a screen
 * (`rules.test.ts`).
 */
import { newIdempotencyKey } from '@/api/client'
import type { ClientPromise, CompanyPromises } from '@/api/hooks/promises'
import { NO_COMPANY, type Company, type TaskDraft } from '@/apps/assistant/card/draft'
import { dueDateText, nextWorkingDay, weekdayOf } from '@/lib/due-date'
import { melbourneDate } from '@/lib/format'
import { taskNotes } from './words'

/** The list with one promise gone. Its count is of every open one, shown here or not. */
export function withoutPromise(list: CompanyPromises, id: string): CompanyPromises {
  return {
    ...list,
    total: Math.max(0, list.total - 1),
    promises: list.promises.filter((promise) => promise.id !== id),
  }
}

/** The list with it back where it was. The same list when it is there already. */
export function withPromiseBack(
  list: CompanyPromises,
  promise: ClientPromise,
  place: number,
): CompanyPromises {
  if (list.promises.some((one) => one.id === promise.id)) return list
  return {
    ...list,
    total: list.total + 1,
    promises: [...list.promises.slice(0, place), promise, ...list.promises.slice(place)],
  }
}

/**
 * The day its task starts with: the day the promise names. Once that has passed, today, as a task
 * can't be due before it (at a weekend, the next working day). With no day named, the next working
 * day, as for the app's other tasks.
 */
export function taskDay(promise: Pick<ClientPromise, 'due_on'>, today: string): string {
  if (promise.due_on !== null && promise.due_on >= today) return promise.due_on
  return promise.due_on !== null && weekdayOf(today) <= 5 ? today : nextWorkingDay(today)
}

/**
 * The Assistant's task card, filled in: the company, the promise's words as the subject, its day,
 * and the words that show it. No AI writes anything here. `promiseId` goes with it, so the promise
 * is told its task once HubSpot has it.
 */
export function promiseTask(
  promise: ClientPromise,
  company: Company,
  by: string | null,
  now = new Date(),
): TaskDraft {
  const today = melbourneDate(now)
  const due = taskDay(promise, today)
  const when = dueDateText(due)
  return {
    key: newIdempotencyKey(),
    by,
    readBack: '',
    unsure: null,
    spoken: false,
    // No command to read back: the card says it from the boxes from the start.
    edited: true,
    startedAt: now.toISOString(),
    action: 'task',
    company: { ...NO_COMPANY, found: company },
    subject: promise.words,
    when,
    whenStart: when,
    due,
    kind: 'todo',
    forWhom: null,
    body: taskNotes(promise, today),
    promiseId: promise.id,
  }
}
