/**
 * Settings' "Finance" group (PLAN-V35 T2-5): the claim limit and Claims' days-to-repay goal sit
 * together, under a name of their own.
 */
import { describe, expect, it } from 'vitest'
import { GROUPS, groupOf } from './settings-groups'

describe('the Finance settings group', () => {
  it('holds the claim limit and the days-to-repay goal', () => {
    expect(groupOf('claim_limit_aud')).toBe('finance')
    expect(groupOf('claims_days_to_repay_target')).toBe('finance')
  })

  it('is named Finance, once', () => {
    expect(GROUPS.filter((group) => group.value === 'finance')).toEqual([
      { value: 'finance', label: 'Finance' },
    ])
  })
})
