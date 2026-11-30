/**
 * Would call and Wouldn't call (PLAN-V29 choice 10): the mark a person gives a lead, from its card
 * or its row on Results. It is the plan's measure, and the next rule change's. The words live here,
 * so the card, the row and the counts say the same thing.
 *
 * The mark is `useful` on the lead: true is Would call, false is Wouldn't call, and null is not
 * marked. Wouldn't call asks "Why not?" for one reason from the list below. An older "Not useful"
 * mark has no reason, and keeps none until someone picks one.
 */
import type { UsefulReason } from '@/api/types'

/**
 * Why not, in the order the picker lists them: the reasons a lead is rejected, then two from the
 * rules (past the lead stage, a competitor), and "Other" last. The words are the server's labels.
 */
export const USEFUL_REASONS: readonly { id: UsefulReason; label: string }[] = [
  { id: 'too_small', label: 'Too small' },
  { id: 'wrong_industry', label: 'Wrong industry' },
  { id: 'already_talking', label: 'Already talking to them' },
  { id: 'bad_timing', label: 'Bad timing' },
  { id: 'not_a_real_sign', label: 'Not a real sign' },
  { id: 'past_stage', label: 'Past the lead stage' },
  { id: 'competitor', label: 'A competitor' },
  { id: 'other', label: 'Other' },
]

/** A lead's mark: Would call (true), Wouldn't call (false, with why not) or not marked (null). */
export interface Mark {
  useful: boolean | null
  /** Why not, with Wouldn't call only. */
  reason: UsefulReason | null
}

/** The parts of a lead (its card or its row) the mark needs. The reason may be left out. */
export interface MarkedLead {
  id: string
  company: string
  useful: boolean | null
  useful_reason?: UsefulReason | null
}

export const WOULD_CALL = 'Would call'
export const WOULD_NOT_CALL = "Wouldn't call"
export const NOT_MARKED = 'Not marked'
export const WHY_NOT = 'Why not?'
export const CLEAR_MARK = 'Clear the mark'
/** What the card's two buttons ask, for a screen reader. */
export const ASK = 'Would you call this lead?'

export const WOULD: Mark = { useful: true, reason: null }
export const NO_MARK: Mark = { useful: null, reason: null }

/** The mark of a lead, with the reason kept only beside Wouldn't call, as the server keeps it. */
export function markOf(lead: Pick<MarkedLead, 'useful' | 'useful_reason'>): Mark {
  return {
    useful: lead.useful,
    reason: lead.useful === false ? (lead.useful_reason ?? null) : null,
  }
}

/** The reason in words. Unknown words show as they came, so nothing is hidden. */
export function usefulReasonLabel(reason: string | null | undefined): string {
  return USEFUL_REASONS.find((item) => item.id === reason)?.label ?? reason ?? ''
}

/** "Would call", "Wouldn't call" or "Not marked". */
export function markWords(useful: boolean | null): string {
  return useful === true ? WOULD_CALL : useful === false ? WOULD_NOT_CALL : NOT_MARKED
}

/** The toast after a mark: "Marked Northwind as Wouldn't call: A competitor." */
export function markedWords(company: string, mark: Mark): string {
  if (mark.useful === null) {
    return `Cleared the mark on ${company}.`
  }
  const reason = mark.useful === false && mark.reason ? `: ${usefulReasonLabel(mark.reason)}` : ''
  return `Marked ${company} as ${markWords(mark.useful)}${reason}.`
}

/** Why not, in a sentence: "Why not: A competitor." */
export function whyNotWords(reason: UsefulReason | null): string {
  return reason ? `Why not: ${usefulReasonLabel(reason)}.` : 'No reason given yet.'
}

/** The card's Wouldn't call button once it is the mark: "Wouldn't call: A competitor". */
export function wouldNotWords(reason: UsefulReason | null): string {
  return `${WOULD_NOT_CALL}: ${reason ? usefulReasonLabel(reason) : 'no reason yet'}`
}
