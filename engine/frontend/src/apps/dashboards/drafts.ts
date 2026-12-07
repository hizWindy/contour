/**
 * What a dashboard row's buttons put in the Assistant's review card (PLAN-V30 choices 5, 24 and
 * 25): a HubSpot task, drafted here with no AI, for the rep to check and send. The card does the
 * rest as it always does: the server's preview, the 5 second hold with Undo, then the send
 * (`apps/assistant/card/`). Nothing is sent on its own.
 *
 * - **A follow-up** is the Assistant's own kind (PLAN-V25 T3-2): a call task, "Follow up with
 *   Northwind", due the next working day, with the row's line as its words ("Called 9 days ago. No
 *   meeting since.").
 * - **A nudge** (a deal gone quiet, or past its close date) is a call task too: "Nudge Northwind".
 * - **The proposal** the client asked for is an email task: "Send the proposal to Northwind".
 * - **A reminder** is the task the server worked out (`ReminderOut`): its subject, day and kind.
 *   (Hand over to Ops was one until PLAN-V35 T4-4: it now opens the deal's job in Ops.)
 * - **A deal's task** names the deal first in its words ("Northwind - Fitout: No contact for 21
 *   days."), since a company can have more than one deal. The task is on the company: the card
 *   has no box for a deal yet (TBC).
 * - **For whom:** the rep, as an empty card starts. The card's "For whom" changes it.
 *
 * Pure code: tested without a screen (`drafts.test.ts`).
 */
import { newIdempotencyKey } from '@/api/client'
import type { DashboardReminder, DashboardRow } from '@/api/types'
import { NO_COMPANY, type TaskDraft } from '@/apps/assistant/card/draft'
import { followUpWithWords } from '@/apps/assistant/card/words'
import { dueDateText } from '@/lib/due-date'
import { melbourneDate } from '@/lib/format'
import { nudgeWith, proposalTo } from './words'

/** The next Monday to Friday after `today` (YYYY-MM-DD). Public holidays aren't known (TBC). */
export function nextWorkingDay(today: string): string {
  const day = new Date(`${today}T12:00:00Z`)
  do {
    day.setUTCDate(day.getUTCDate() + 1)
  } while (day.getUTCDay() === 0 || day.getUTCDay() === 6)
  return day.toISOString().slice(0, 10)
}

interface TaskParts {
  subject: string
  due: string
  kind: TaskDraft['kind']
}

/** A task card's draft for the row's company, as an empty card is, with its boxes filled in. */
function taskDraft(row: DashboardRow, parts: TaskParts, by: string | null, now: Date): TaskDraft {
  const when = dueDateText(parts.due)
  return {
    key: newIdempotencyKey(),
    by,
    readBack: '',
    unsure: null,
    spoken: false,
    // No AI read anything: the card says its read-back from the boxes from the start.
    edited: true,
    startedAt: now.toISOString(),
    action: 'task',
    company: { ...NO_COMPANY, found: { key: row.company.hubspot_id, name: row.company.name } },
    subject: parts.subject,
    when,
    whenStart: when,
    due: parts.due,
    kind: parts.kind,
    forWhom: null,
    body: row.deal ? `${row.deal.name}: ${row.line}` : row.line,
  }
}

/** A task due the next working day after today, in Melbourne. */
function nextDay(now: Date): string {
  return nextWorkingDay(melbourneDate(now))
}

/** "Draft a follow-up": a call task, due the next working day. */
export function followUpDraft(
  row: DashboardRow,
  by: string | null,
  now: Date = new Date(),
): TaskDraft {
  return taskDraft(
    row,
    { subject: followUpWithWords(row.company.name), due: nextDay(now), kind: 'call' },
    by,
    now,
  )
}

/** "Draft a nudge": a call task about a deal gone quiet or past its date, due the next working day. */
export function nudgeDraft(
  row: DashboardRow,
  by: string | null,
  now: Date = new Date(),
): TaskDraft {
  return taskDraft(
    row,
    { subject: nudgeWith(row.company.name), due: nextDay(now), kind: 'call' },
    by,
    now,
  )
}

/** "Send the proposal": an email task, due the next working day. */
export function proposalDraft(
  row: DashboardRow,
  by: string | null,
  now: Date = new Date(),
): TaskDraft {
  return taskDraft(
    row,
    { subject: proposalTo(row.company.name), due: nextDay(now), kind: 'email' },
    by,
    now,
  )
}

/** "Set a reminder": the task the server worked out, for the rep to check. */
export function reminderDraft(
  row: DashboardRow,
  reminder: DashboardReminder,
  by: string | null,
  now: Date = new Date(),
): TaskDraft {
  // A day that has gone while the page stayed open becomes the next working day.
  const today = melbourneDate(now)
  const due = reminder.due < today ? nextWorkingDay(today) : reminder.due
  return taskDraft(row, { subject: reminder.subject, due, kind: reminder.kind }, by, now)
}
