/**
 * The quick review's rules (PLAN-V31 T1-3, choice 9), from made-up deals (`fixtures.ts`): This
 * week is the top flag's action, else the stage's first next step; then up to 3 next steps, the
 * other flags' actions first; then what's missing.
 *
 * And the verdict that is never blank (PLAN-V40 T2-2, choice 13): the checks' version before a
 * review, an old review's Where it stands, a thin deal's "Not enough to judge", and a review in
 * PLAN-V40's form.
 */
import { describe, expect, it } from 'vitest'
import type { DealCheck } from '@/api/types'
import {
  AMBER,
  checksVerdictOf,
  dealOut,
  GREEN,
  newReview,
  oldReview,
  readyReview,
  RED,
  THIN_WORDS,
} from './fixtures'
import {
  isEmpty,
  QUICK_STEPS_MAX,
  quickReviewOf,
  VERDICT_REASONS_MAX,
  verdictOf,
} from './quick-review'

const CLEAR: DealCheck[] = [
  { id: 'no_contact', state: 'clear', words: null, action: null },
  { id: 'no_next_step', state: 'clear', words: null, action: null },
]

describe('the quick review', () => {
  it("leads with the top flag's action, then the other flags' and the playbook's, then what's missing", () => {
    const deal = dealOut(RED, {
      checks: [
        {
          id: 'no_contact',
          state: 'flag',
          words: 'No contact for 3 months',
          action: 'Call the main contact this week',
        },
        {
          id: 'stuck_in_stage',
          state: 'flag',
          words: 'In this stage for 52 days',
          action: 'Agree what moves the deal to its next stage',
        },
        // A check that can't say yet is no flag: it adds no step.
        {
          id: 'few_contacts',
          state: 'needs_contacts',
          words: 'Needs HubSpot contacts',
          action: 'x',
        },
        { id: 'no_next_step', state: 'clear', words: null, action: null },
      ],
      next_steps: ['Confirm the budget holder', 'Book a site visit', 'Send the floor plan'],
    })
    expect(quickReviewOf(deal)).toEqual({
      thisWeek: 'Call the main contact this week',
      nextSteps: [
        'Agree what moves the deal to its next stage',
        'Confirm the budget holder',
        'Book a site visit',
      ],
      missing: ['Amount', 'Close date'],
    })
    expect(QUICK_STEPS_MAX).toBe(3)
  })

  it("with no flag, this week is the stage's first next step", () => {
    const deal = dealOut(GREEN, {
      checks: CLEAR,
      missing: [],
      next_steps: ['Book a first meeting', 'Ask who else they are talking to'],
    })
    expect(quickReviewOf(deal)).toEqual({
      thisWeek: 'Book a first meeting',
      nextSteps: ['Ask who else they are talking to'],
      missing: [],
    })
  })

  it("takes no playbook step for a stage the playbook doesn't list, as the page says", () => {
    const deal = dealOut(GREEN, { checks: CLEAR, stage_listed: false, next_steps: ['Agree it'] })
    expect(quickReviewOf(deal)).toEqual({
      thisWeek: null,
      nextSteps: [],
      missing: ['Amount', 'Close date'],
    })
  })

  it('says a step once, skips a flag with no action, and keeps the top flag first', () => {
    const deal = dealOut(
      {
        ...RED,
        top_flag: {
          id: 'few_contacts',
          words: 'Only 1 contact',
          action: 'Add a second contact to the deal',
        },
      },
      {
        checks: [
          {
            id: 'no_decision_maker',
            state: 'flag',
            words: 'No decision maker tagged',
            action: null,
          },
          {
            id: 'few_contacts',
            state: 'flag',
            words: 'Only 1 contact',
            action: 'Add a second contact to the deal',
          },
        ],
        next_steps: ['add a second contact to the deal ', 'Book a site visit'],
        missing: [
          { id: 'deal_overview', label: 'deal overview' },
          { id: 'deal_overview', label: 'deal overview' },
        ],
      },
    )
    expect(quickReviewOf(deal)).toEqual({
      thisWeek: 'Add a second contact to the deal',
      nextSteps: ['Book a site visit'],
      missing: ['Deal overview'],
    })
  })

  it('has nothing to say with no flag, no step and nothing missing', () => {
    const quick = quickReviewOf(
      dealOut(GREEN, { checks: CLEAR, missing: [], missing_words: null, next_steps: [] }),
    )
    expect(isEmpty(quick)).toBe(true)
    expect(isEmpty(quickReviewOf(dealOut(RED)))).toBe(false)
  })
})

describe('the verdict is never blank (PLAN-V40 T2-2)', () => {
  it("before a review, it is the checks' version: the top flags as reasons, with no sources", () => {
    const deal = dealOut(RED)
    expect(deal.checks_verdict).toEqual(checksVerdictOf(deal))
    expect(verdictOf(deal, null)).toEqual({
      from: 'checks',
      sentence: null,
      reasons: [
        { text: 'No contact for 3 months', sources: [] },
        { text: 'In one stage for 52 days', sources: [] },
      ],
      basedOn: null,
      thin: false,
      stands: [],
    })
  })

  it("keeps the server's own checks' version, 3 reasons at most", () => {
    const deal = dealOut(AMBER, {
      checks_verdict: {
        word: 'off_track',
        thin: false,
        text: null,
        reasons: [
          { id: 'close_date_passed', text: 'The close date passed 20 days ago' },
          { id: 'no_next_step', text: 'No next step' },
          { id: 'no_contact', text: 'No contact for 40 days' },
          { id: 'few_contacts', text: 'Only 1 contact on the deal' },
        ],
      },
    })
    const verdict = verdictOf(deal, null)
    expect(VERDICT_REASONS_MAX).toBe(3)
    expect(verdict.reasons.map((line) => line.text)).toEqual([
      'The close date passed 20 days ago',
      'No next step',
      'No contact for 40 days',
    ])
    expect(verdict.from).toBe('checks')
  })

  it("a server without the checks' version still gives the top flags, from the deal's checks", () => {
    const deal = dealOut(RED, { checks_verdict: undefined })
    const verdict = verdictOf(deal, null)
    expect(verdict.from).toBe('checks')
    expect(verdict.reasons.map((line) => line.text)).toEqual([
      'No contact for 3 months',
      'In one stage for 52 days',
    ])
  })

  it('a thin deal says "Not enough to judge", from the checks or from the review', () => {
    const thin = dealOut(RED)
    const deal = { ...thin, checks_verdict: checksVerdictOf(thin, true) }
    expect(verdictOf(deal, null)).toMatchObject({
      from: 'checks',
      sentence: { text: THIN_WORDS, sources: [] },
      thin: true,
    })
    expect(THIN_WORDS).toBe('Not enough to judge: no calls, meetings or research in 90 days.')

    // A review made with too little to judge: code's words, never AI's, with the top flags.
    const review = newReview().review
    if (!review) throw new Error('No review')
    const body = {
      ...review,
      verdict: {
        word: 'off_track' as const,
        text: THIN_WORDS,
        sources: [],
        from_checks: true,
        thin: true,
      },
      reasons: [{ text: 'No contact for 3 months', sources: ['F3'] }],
    }
    expect(verdictOf(dealOut(RED), body)).toMatchObject({
      from: 'checks',
      sentence: { text: THIN_WORDS, sources: [] },
      reasons: [{ text: 'No contact for 3 months', sources: ['F3'] }],
      thin: true,
    })
  })

  it('a review saved before PLAN-V40 shows its Where it stands, as before', () => {
    const body = readyReview().review
    expect(verdictOf(dealOut(RED), body)).toEqual({
      from: 'old_review',
      sentence: null,
      reasons: [],
      basedOn: null,
      thin: false,
      stands: [
        { text: 'The CFO wants two floors in the CBD by March.', sources: ['C1'] },
        { text: 'The board meets on Friday to sign off the budget.', sources: ['C1'] },
      ],
    })
  })

  it("a review older still, with no Where it stands, falls back to the checks' version", () => {
    expect(verdictOf(dealOut(RED), oldReview().review).from).toBe('checks')
    // A ready review that came back empty, too.
    expect(verdictOf(dealOut(RED), null).reasons).toHaveLength(2)
  })

  it("a review in PLAN-V40's form: AI's sentence, its reasons with their sources, and Based on", () => {
    expect(verdictOf(dealOut(RED), newReview().review)).toEqual({
      from: 'review',
      sentence: {
        text: 'The CFO wants to move by March, but nobody has called since 12 Nov.',
        sources: ['C1', 'F3'],
      },
      reasons: [
        { text: 'The board meets on Friday to sign off the budget.', sources: ['C1'] },
        { text: 'No call or meeting is booked ahead.', sources: ['F3'] },
      ],
      basedOn: 'Based on 1 call and HubSpot.',
      thin: false,
      stands: [],
    })
  })

  it("a review whose sentence was left out is the checks': no sentence, the top flags as reasons", () => {
    const review = newReview().review
    if (!review) throw new Error('No review')
    const body = {
      ...review,
      verdict: {
        word: 'off_track' as const,
        text: null,
        sources: [],
        from_checks: true,
        thin: false,
      },
      reasons: [{ text: 'No contact for 3 months', sources: ['F3'] }],
    }
    expect(verdictOf(dealOut(RED), body)).toEqual({
      from: 'checks',
      sentence: null,
      reasons: [{ text: 'No contact for 3 months', sources: ['F3'] }],
      basedOn: 'Based on 1 call and HubSpot.',
      thin: false,
      stands: [],
    })
  })
})
