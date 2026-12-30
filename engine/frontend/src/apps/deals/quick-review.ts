/**
 * The quick review (PLAN-V31 T1-3, choice 9): what a deal's page shows at once, before Claude's
 * review comes. It is built only from what the page already has (`DealOut`), so it needs no
 * request and no Claude. It takes the shape of Claude's review where it can:
 *
 * - **This week:** the top flag's action, else the stage's first good next step.
 * - **Next steps:** up to 3 more, the other flags' actions first, then the playbook's.
 * - **What's missing:** the stage's must-haves the deal has empty, like "Amount".
 *
 * The playbook's steps count only for a stage it lists. A step said twice shows once. Claude's
 * review takes its place once it is ready (`page-data.ts`: "Do this week" and Next steps).
 *
 * **The verdict is never blank** (PLAN-V40 T2-2, choice 13; `verdictOf`). The verdict block at the
 * top of the page (`review.tsx`) shows what there is, best first:
 *
 * - **A review in PLAN-V40's form:** AI's one sentence, up to 3 reasons, each with the review's
 *   fact ids for its plain source line, and "Based on…", which code writes.
 * - **A review whose sentence is the checks'** (`verdict.from_checks`): AI's sentence was left out,
 *   or there is too little to judge, so code's "Not enough to judge: …" stands in its place. Its
 *   reasons are the top flags. The page says "From the deal's checks", never the AI-made mark.
 * - **A review saved before PLAN-V40:** its Where it stands, as the page showed it then.
 * - **No review yet, reviews off, one that failed, or an old one with nothing to say:** the
 *   checks' version (`checks_verdict`), free: the top flags as reasons, and code's words for a thin
 *   deal. A server without it gets the top flags from the deal's own checks.
 *
 * The word (Off track, Needs a look, On track) isn't here: it is today's rating, the same in the
 * list, whatever the review said when it was made (choice 8). Each part comes from its own field,
 * so a review can fill them one by one as they arrive (PLAN-V40 T5-4).
 */
import type { DealOut, ReviewBody } from '@/api/types'
import { firstUpper } from './words'

/** The most next steps a review shows after "This week", as Claude's review does. */
export const QUICK_STEPS_MAX = 3

export interface QuickReview {
  /** What to do this week, or null when the checks and the playbook have nothing. */
  thisWeek: string | null
  /** Up to 3 more steps, most important first. */
  nextSteps: string[]
  /** The empty must-haves, in sentence case: "Amount", "Close date". */
  missing: string[]
}

/** Each step once, in order, without blanks. Case and spaces at the ends don't make a new step. */
function eachOnce(steps: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>()
  const kept: string[] = []
  for (const step of steps) {
    const text = step?.trim() ?? ''
    const key = text.toLowerCase()
    if (text === '' || seen.has(key)) continue
    seen.add(key)
    kept.push(text)
  }
  return kept
}

export function quickReviewOf(deal: DealOut): QuickReview {
  // The checks come most important first, so the flags' actions keep that order. The top flag
  // leads even if the list were ever out of order.
  const flagged = deal.checks.filter((check) => check.state === 'flag').map((check) => check.action)
  const playbook = deal.stage_listed ? deal.next_steps : []
  const steps = eachOnce([deal.deal.top_flag?.action, ...flagged, ...playbook])
  return {
    thisWeek: steps[0] ?? null,
    nextSteps: steps.slice(1, 1 + QUICK_STEPS_MAX),
    missing: eachOnce(deal.missing.map((field) => firstUpper(field.label))),
  }
}

/** True when the quick review has nothing to say: no flags, no steps and nothing missing. */
export function isEmpty(quick: QuickReview): boolean {
  return quick.thisWeek === null && quick.nextSteps.length === 0 && quick.missing.length === 0
}

/** The most reasons the verdict shows, as the review keeps (PLAN-V40 choice 8). */
export const VERDICT_REASONS_MAX = 3

/** One line of the verdict: its words, and the review's fact ids it cites. */
export interface VerdictLine {
  text: string
  /** The review's fact ids (F1, C2), for its plain source line. None for the checks' own words. */
  sources: string[]
}

/**
 * Where the verdict's words come from: AI's review, the deal's checks (choice 13), or a review
 * saved before PLAN-V40 (its Where it stands).
 */
export type VerdictFrom = 'review' | 'checks' | 'old_review'

export interface Verdict {
  from: VerdictFrom
  /** One sentence: AI's, or code's "Not enough to judge: …" for a thin deal. Null: none. */
  sentence: VerdictLine | null
  /** Up to 3 reasons, the strongest first: AI's with their sources, or the top flags. */
  reasons: VerdictLine[]
  /** "Based on 2 calls, 1 meeting and HubSpot.", made by code (choice 9). Null: not said. */
  basedOn: string | null
  /** Too little to judge (choice 10): no connected call, held meeting or fresh research. */
  thin: boolean
  /** A review saved before PLAN-V40: its Where it stands, up to 3 points, as before. */
  stands: VerdictLine[]
}

function lineOf(line: { text: string; sources?: readonly string[] }): VerdictLine | null {
  const text = line.text.trim()
  return text ? { text, sources: [...(line.sources ?? [])] } : null
}

function linesOf(lines: readonly { text: string; sources?: readonly string[] }[]): VerdictLine[] {
  return lines
    .map(lineOf)
    .filter((line): line is VerdictLine => line !== null)
    .slice(0, VERDICT_REASONS_MAX)
}

/**
 * The checks' version (choice 13): the server's (`checks_verdict`), or, from a server without it,
 * the top flags of the deal's own checks.
 */
function checksVersion(deal: DealOut): Verdict {
  const checks = deal.checks_verdict
  if (checks) {
    const text = checks.text?.trim()
    return {
      from: 'checks',
      sentence: text ? { text, sources: [] } : null,
      reasons: linesOf(checks.reasons),
      basedOn: null,
      thin: checks.thin,
      stands: [],
    }
  }
  const flags = deal.checks
    .filter((check) => check.state === 'flag')
    .map((check) => ({ text: check.words ?? '' }))
  return {
    from: 'checks',
    sentence: null,
    reasons: linesOf(flags),
    basedOn: null,
    thin: false,
    stands: [],
  }
}

/**
 * The verdict block's words (T2-2, choice 13), from the deal and its ready review's answer
 * (`body`, or null before one is ready): never blank.
 */
export function verdictOf(deal: DealOut, body: ReviewBody | null): Verdict {
  const verdict = body?.verdict
  if (body && verdict) {
    const fromChecks = verdict.from_checks
    const text = verdict.text?.trim()
    const based = body.based_on?.trim()
    return {
      from: fromChecks ? 'checks' : 'review',
      // Code's words cite nothing: only AI's sentence has sources.
      sentence: text ? { text, sources: fromChecks ? [] : [...verdict.sources] } : null,
      reasons: linesOf(body.reasons ?? []),
      basedOn: based ? based : null,
      thin: verdict.thin,
      stands: [],
    }
  }
  const stands = linesOf(body?.where_it_stands ?? [])
  if (stands.length > 0) {
    return { from: 'old_review', sentence: null, reasons: [], basedOn: null, thin: false, stands }
  }
  return checksVersion(deal)
}
