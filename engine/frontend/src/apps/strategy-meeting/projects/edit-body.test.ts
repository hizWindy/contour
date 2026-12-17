/**
 * What a project's Edit sends (PLAN-V38 T2-3, choice 8): only what changed, with the version last
 * read, never Focus follow-up for Client relations, and nothing a field in HubSpot keeps.
 */
import { describe, expect, it } from 'vitest'
import type { StrategySource } from '@/api/hooks/strategy-projects'
import { canEditHere, editableHere, moveBody, ratingChoice } from './edit-body'
import { strategyProject } from './fixtures'

const kept = (fact: StrategySource['fact'], where: StrategySource['where']): StrategySource => ({
  fact,
  where,
  words: where === 'hubspot' ? 'From HubSpot.' : 'Kept in Contour HQ.',
})

describe('which facts Edit changes here', () => {
  it('changes a fact kept in Contour HQ, or one the server names no place for', () => {
    expect(editableHere([kept('group', 'contour')], 'group')).toBe(true)
    expect(editableHere([], 'rating')).toBe(true)
    expect(editableHere([kept('rating', 'hubspot')], 'rating')).toBe(false)
  })

  it('shows Edit while one of the three is changed here', () => {
    const allInHubSpot = [
      kept('group', 'hubspot'),
      kept('focus', 'hubspot'),
      kept('rating', 'hubspot'),
    ]
    expect(canEditHere(allInHubSpot)).toBe(false)
    expect(canEditHere([kept('group', 'hubspot'), kept('focus', 'hubspot')])).toBe(true)
  })
})

describe('what Save sends', () => {
  const project = strategyProject({ version: 7, rating: 4, focus: false, group: 'bd' })

  it('sends nothing when nothing changed', () => {
    expect(moveBody(project, { group: 'bd', focus: false, rating: '4' })).toBeNull()
  })

  it('sends only what changed, with the version last read', () => {
    expect(moveBody(project, { group: 'bd', focus: false, rating: '2' })).toEqual({
      version: 7,
      rating: 2,
    })
    expect(moveBody(project, { group: 'bd', focus: true, rating: '4' })).toEqual({
      version: 7,
      focus: true,
    })
    expect(moveBody(project, { group: 'bd', focus: false, rating: 'none' })).toEqual({
      version: 7,
      rating: null,
    })
  })

  it('never sends Focus follow-up for Client relations: the move ends it on the server', () => {
    const focused = strategyProject({ version: 2, focus: true, section: 'bd_focus' })
    expect(moveBody(focused, { group: 'cr', focus: true, rating: '4' })).toEqual({
      version: 2,
      group: 'cr',
    })
  })

  it('reads a rating as a choice', () => {
    expect(ratingChoice(null)).toBe('none')
    expect(ratingChoice(3)).toBe('3')
    // Not one of the five: no rating.
    expect(ratingChoice(9)).toBe('none')
  })
})
