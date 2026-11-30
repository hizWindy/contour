/** PLAN-V29 T1-4: the words of a mark, and the reasons in the picker's order. */
import { describe, expect, it } from 'vitest'
import type { UsefulReason } from '@/api/types'
import {
  markedWords,
  markOf,
  markWords,
  USEFUL_REASONS,
  usefulReasonLabel,
  whyNotWords,
  wouldNotWords,
} from './marks-data'
import { sameMark } from './use-mark'

/** Every word the API takes, in the backend's own order (`tables.USEFUL_REASONS`). A word added
 * there and missing here fails to compile: the record must name each one. */
const EVERY_REASON: Record<UsefulReason, true> = {
  too_small: true,
  wrong_industry: true,
  already_talking: true,
  bad_timing: true,
  not_a_real_sign: true,
  past_stage: true,
  competitor: true,
  other: true,
}

describe('the reasons (PLAN-V29 choice 10)', () => {
  it('lists every reason once, in the backend order, with Other last', () => {
    expect(USEFUL_REASONS.map((item) => item.id)).toEqual(Object.keys(EVERY_REASON))
    expect(USEFUL_REASONS.map((item) => item.label)).toEqual([
      'Too small',
      'Wrong industry',
      'Already talking to them',
      'Bad timing',
      'Not a real sign',
      'Past the lead stage',
      'A competitor',
      'Other',
    ])
  })

  it('shows a word it does not know as it came', () => {
    expect(usefulReasonLabel('competitor')).toBe('A competitor')
    expect(usefulReasonLabel('a_new_word')).toBe('a_new_word')
    expect(usefulReasonLabel(null)).toBe('')
  })
})

describe('the words of a mark', () => {
  it('says each mark, and the toast after it names the company', () => {
    expect(markWords(true)).toBe('Would call')
    expect(markWords(false)).toBe("Wouldn't call")
    expect(markWords(null)).toBe('Not marked')
    expect(markedWords('Northwind', { useful: true, reason: null })).toBe(
      'Marked Northwind as Would call.',
    )
    expect(markedWords('Northwind', { useful: false, reason: 'past_stage' })).toBe(
      "Marked Northwind as Wouldn't call: Past the lead stage.",
    )
    expect(markedWords('Northwind', { useful: null, reason: null })).toBe(
      'Cleared the mark on Northwind.',
    )
  })

  it('says why not, and says so when an older mark has no reason', () => {
    expect(whyNotWords('too_small')).toBe('Why not: Too small.')
    expect(whyNotWords(null)).toBe('No reason given yet.')
    expect(wouldNotWords('competitor')).toBe("Wouldn't call: A competitor")
    expect(wouldNotWords(null)).toBe("Wouldn't call: no reason yet")
  })

  it("keeps a reason only beside Wouldn't call, and an undefined reason is none", () => {
    expect(markOf({ useful: false, useful_reason: 'other' })).toEqual({
      useful: false,
      reason: 'other',
    })
    expect(markOf({ useful: true, useful_reason: 'other' })).toEqual({ useful: true, reason: null })
    expect(markOf({ useful: false })).toEqual({ useful: false, reason: null })
  })

  it('picking the mark already there changes nothing', () => {
    expect(sameMark({ useful: true, reason: null }, { useful: true, reason: null })).toBe(true)
    expect(
      sameMark({ useful: false, reason: 'other' }, { useful: false, reason: 'too_small' }),
    ).toBe(false)
    expect(sameMark({ useful: null, reason: null }, { useful: false, reason: null })).toBe(false)
  })
})
