/**
 * Settings' "Finance" group (PLAN-V35 T2-5, T3-5): the claim limit and Claims' days-to-repay goal
 * sit together under a name of their own, with Card coding's four.
 */
import { describe, expect, it } from 'vitest'
import { choiceWords, GROUPS, groupOf } from './settings-groups'

describe('the Finance settings group', () => {
  it('holds the claim limit and the days-to-repay goal', () => {
    expect(groupOf('claim_limit_aud')).toBe('finance')
    expect(groupOf('claims_days_to_repay_target')).toBe('finance')
  })

  it("holds Card coding's export, its due day, and the AI suggestions with their limit", () => {
    for (const key of [
      'card_export_format',
      'card_export_working_day',
      'ai_card_coding_enabled',
      'ai_card_coding_cap_usd',
    ]) {
      expect(groupOf(key), key).toBe('finance')
    }
  })

  it("says the export's layouts by their names", () => {
    expect(choiceWords('card_export_format', 'xero')).toBe('Xero')
    expect(choiceWords('card_export_format', 'myob')).toBe('MYOB')
  })

  it("keeps the card coding task's own model and effort with the AI tasks", () => {
    for (const key of [
      'model_card_coding',
      'effort_card_coding',
      'think_first_card_coding',
      'max_tokens_card_coding',
    ]) {
      expect(groupOf(key), key).toBe('ai_tasks')
    }
  })

  it('is named Finance, once', () => {
    expect(GROUPS.filter((group) => group.value === 'finance')).toEqual([
      { value: 'finance', label: 'Finance' },
    ])
  })
})
