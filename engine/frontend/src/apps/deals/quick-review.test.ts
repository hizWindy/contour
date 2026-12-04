/**
 * The quick review's rules (PLAN-V31 T1-3, choice 9), from made-up deals (`fixtures.ts`): This
 * week is the top flag's action, else the stage's first next step; then up to 3 next steps, the
 * other flags' actions first; then what's missing.
 */
import { describe, expect, it } from 'vitest'
import type { DealCheck } from '@/api/types'
import { dealOut, GREEN, RED } from './fixtures'
import { isEmpty, QUICK_STEPS_MAX, quickReviewOf } from './quick-review'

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
