/**
 * "Make it a task" on the thank-you email (PLAN-V41 T3-4): the Assistant's own task card, filled in
 * with the email as it stands. It is an email to send, for today, as a thank-you is worth most the
 * same day (at a weekend, the next working day). No AI writes anything here. `thankYouId` goes with
 * it, so the email says "Task added" once HubSpot has it.
 */
import { newIdempotencyKey } from '@/api/client'
import type { ThankYou } from '@/api/hooks/thank-you'
import { NO_COMPANY, type TaskDraft } from '@/apps/assistant/card/draft'
import { dueDateText, nextWorkingDay, weekdayOf } from '@/lib/due-date'
import { melbourneDate } from '@/lib/format'
import type { EmailText } from './thank-you-kept'

export function thankYouTask(
  out: Pick<ThankYou, 'id' | 'company_key' | 'company_name'>,
  email: EmailText,
  by: string | null,
  now = new Date(),
): TaskDraft {
  const today = melbourneDate(now)
  const due = weekdayOf(today) <= 5 ? today : nextWorkingDay(today)
  const when = dueDateText(due)
  const name = out.company_name?.trim() ?? ''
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
    // With no company on the meeting, the card asks for one.
    company: out.company_key
      ? { ...NO_COMPANY, found: { key: out.company_key, name } }
      : { ...NO_COMPANY, heard: name },
    subject: email.subject.trim(),
    when,
    whenStart: when,
    due,
    kind: 'email',
    forWhom: null,
    body: email.body.trim(),
    thankYouId: out.id ?? undefined,
  }
}
