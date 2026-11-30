/**
 * The review's plain parts (PLAN-V29 choices 33 and 35): its sources by id, the email as text for
 * Copy, and the email as a HubSpot task for Make it a task. Plain functions, so they are tested on
 * their own.
 */
import type {
  AssistantTaskIn,
  DealReviewOut,
  DealRow,
  ReviewEmail,
  ReviewSource,
} from '@/api/types'
import { melbourneDate } from '@/lib/format'

/** The review's sources by id (F1, C2, R1), for each line's chips. */
export type SourceMap = ReadonlyMap<string, ReviewSource>

export function sourceMapOf(review: DealReviewOut | undefined): SourceMap {
  return new Map((review?.sources ?? []).map((source) => [source.id, source]))
}

/** The task route's limits (the contract): a subject of 200 characters, a body of 2,000. */
export const TASK_SUBJECT_MAX = 200
export const TASK_BODY_MAX = 2000

/** The email as text: what Copy copies. */
export function emailText(email: ReviewEmail): string {
  return `Subject: ${email.subject}\n\n${email.lines.map((line) => line.text).join('\n')}`
}

/** The email as one task, due today in Melbourne, on the deal's company and the deal itself. */
export function taskBodyOf(
  deal: DealRow,
  email: ReviewEmail,
  today: string = melbourneDate(),
): AssistantTaskIn {
  return {
    company_key: deal.company_key,
    subject: email.subject.slice(0, TASK_SUBJECT_MAX),
    body: email.lines
      .map((line) => line.text)
      .join('\n')
      .slice(0, TASK_BODY_MAX),
    due: today,
    kind: 'email',
    deal_id: deal.deal_id,
  }
}
