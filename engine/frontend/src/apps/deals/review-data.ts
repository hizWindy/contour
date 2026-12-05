/**
 * The review's plain parts (PLAN-V29 choices 33 and 35): its sources by id, the calls it read, the
 * email as text for Copy, and the email or a step as a HubSpot task for Make it a task (PLAN-V32
 * choice 18). Plain functions, so they are tested on their own.
 */
import type {
  AssistantTaskIn,
  DealFillLine,
  DealFillOut,
  DealReviewOut,
  DealRow,
  ReviewEmail,
  ReviewSource,
} from '@/api/types'
import { plainSource, type PlainSource } from '@/components/sources'
import { melbourneDate } from '@/lib/format'

/** The review's sources by id (F1, C2, R1), for each line's plain source line. */
export type SourceMap = ReadonlyMap<string, ReviewSource>

export function sourceMapOf(review: DealReviewOut | undefined): SourceMap {
  return new Map((review?.sources ?? []).map((source) => [source.id, source]))
}

/**
 * The sources a line cites, in the shared plain shape (PLAN-V32 T1-2): its kind and date as the
 * server sends them, never its label (labels hold dates too). An id the review doesn't list is
 * left out: the server drops a line with no real source, so it has none to show.
 */
export function plainSourcesOf(ids: readonly string[], sources: SourceMap): PlainSource[] {
  return ids.flatMap((id) => {
    const source = sources.get(id)
    return source ? [plainSource(source)] : []
  })
}

/** The task route's limits (the contract): a subject of 200 characters, a body of 2,000. */
export const TASK_SUBJECT_MAX = 200
export const TASK_BODY_MAX = 2000

/** The email as text: what Copy copies. */
export function emailText(email: ReviewEmail): string {
  return `Subject: ${email.subject}\n\n${email.lines.map((line) => line.text).join('\n')}`
}

/**
 * The calls the review read, for "from the deal, its checks and 3 calls": the calls its lines
 * cite (each once, by its record), or the count the server sent while it read them. Null when
 * the data says neither.
 */
export function callsRead(review: DealReviewOut): number | null {
  const calls = new Set(
    review.sources
      .filter((source) => source.kind === 'call')
      .map((source) => source.url ?? source.id),
  )
  if (calls.size > 0) return calls.size
  const count = review.stage_count
  return count?.what === 'calls' && count.count > 0 ? count.count : null
}

/** What a step asks for, as a HubSpot task's kind: an email, a call, or a to-do. */
export type TaskKind = AssistantTaskIn['kind']

/**
 * A step as one HubSpot task (PLAN-V32 choice 18), due today in Melbourne, on the deal's company
 * and the deal: the step's words as its subject, and its why, if any, as its body.
 */
export function stepTaskOf(
  deal: DealRow,
  step: { text: string; why?: string | null },
  kind: TaskKind,
  today: string = melbourneDate(),
): AssistantTaskIn {
  return {
    company_key: deal.company_key,
    subject: step.text.slice(0, TASK_SUBJECT_MAX),
    body: (step.why ?? '').slice(0, TASK_BODY_MAX),
    due: today,
    kind,
    deal_id: deal.deal_id,
  }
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

/** What our log says happened to each field once sent: written, held, failed. */
const SHOWN_AFTER: ReadonlySet<DealFillLine['state']> = new Set([
  'written',
  'held',
  'failed',
  'kept',
  'refused',
])

/**
 * What happened to each of this review's fills once sent, by field, as our log has it
 * (`DealOut.fills`): what each missing field's row says after Fill in HubSpot. Empty before a
 * send, and for a log of another review.
 */
export function sentFills(
  review: Pick<DealReviewOut, 'id'>,
  log: DealFillOut | null,
): ReadonlyMap<string, DealFillLine> {
  const lines = log && log.review_id === review.id && log.status !== 'previewed' ? log.fills : []
  return new Map(
    lines.filter((line) => SHOWN_AFTER.has(line.state)).map((line) => [line.field, line]),
  )
}
