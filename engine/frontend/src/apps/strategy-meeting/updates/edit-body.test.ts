/**
 * Edit's one change (PLAN-V38 T3-3): only what the person changed is sent, the draft's own words
 * stay the draft, a kept update keeps the words and the next action there now (T3-5), and a field
 * put back to the deal's own value takes their change away. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { StrategyUpdate } from '@/api/hooks/strategy-updates'
import { contoso, JO, northwind, NORTHWIND_DRAFT, NORTHWIND_NOW, SAM } from './fixtures'
import { editBody, formOf, placeOf } from './edit-body'

const REP_RATING = {
  ...northwind().fields[0],
  field: 'rating' as const,
  label: 'Rating',
  source: 'rep' as const,
  value_on: null,
  value_int: 5,
  why: null,
}

describe("Edit's form", () => {
  it('opens with the words a save keeps and each field as it will be saved', () => {
    const card = northwind({ fields: [...northwind().fields, REP_RATING] })
    expect(formOf(card, SAM)).toEqual({
      text: NORTHWIND_DRAFT,
      what: 'Send the Level 12 test fit',
      dueOn: '2026-12-23',
      ownerId: SAM.id,
      place: 'bd',
      strategyOn: '2027-02-26',
      closeOn: '',
      rating: '5',
    })
    expect(formOf(contoso(), SAM)).toMatchObject({ what: '', ownerId: SAM.id, place: 'cr' })
  })

  it('sends nothing when nothing changed', () => {
    const card = northwind()
    const start = formOf(card, SAM)
    expect(editBody(card, start, start)).toBeNull()
  })

  it("sends the person's own words, and the draft's words go back to the draft", () => {
    const card = northwind()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, text: '  Their board meets on 4 Feb.  ' })).toEqual({
      version: 1,
      choice: 'own',
      own_text: 'Their board meets on 4 Feb.',
    })
    const own = northwind({ choice: 'own', own_text: 'Mine.', will_save: 'Mine.' })
    const back = formOf(own, SAM)
    expect(editBody(own, back, { ...back, text: NORTHWIND_DRAFT })).toEqual({
      version: 1,
      choice: 'draft',
    })
  })

  it('clears the next action back to the draft’s when its words are emptied', () => {
    const card = northwind({
      next_action: { what: 'Call Jo', due_on: null, owner: JO },
    })
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, what: '' })).toEqual({
      version: 1,
      next_action: null,
    })
  })

  it("sends the deal's fields, and putting one back takes the change away", () => {
    const card = northwind({ fields: [...northwind().fields, REP_RATING] })
    const start = formOf(card, SAM)
    expect(
      editBody(card, start, { ...start, closeOn: '2027-05-31', strategyOn: '2027-03-15' }),
    ).toEqual({
      version: 1,
      fields: { close_on: '2027-05-31', strategy_on: '2027-03-15' },
    })
    expect(editBody(card, start, { ...start, rating: '4' })).toEqual({
      version: 1,
      undo_fields: ['rating'],
    })
  })

  it('moves it on the list, or takes it off', () => {
    const card = northwind()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, place: 'focus' })).toEqual({
      version: 1,
      fields: { group: 'bd', focus: true },
    })
    expect(editBody(card, start, { ...start, place: 'cr' })).toEqual({
      version: 1,
      fields: { group: 'cr' },
    })
    expect(editBody(card, start, { ...start, place: 'off' })).toEqual({
      version: 1,
      fields: { take_off: true },
    })
    const off = northwind({
      fields: [
        {
          ...REP_RATING,
          field: 'take_off',
          label: 'Take it off the list',
          value_int: null,
          value_flag: true,
        },
      ],
    })
    expect(placeOf(off)).toBe('off')
    const back = formOf(off, SAM)
    expect(editBody(off, back, { ...back, place: 'bd' })).toEqual({
      version: 1,
      fields: { group: 'bd', focus: false, take_off: false },
    })
  })
})

describe('A kept update (T3-5): the words and the next action there now', () => {
  const NOW_ACTION = { what: 'Call their CFO', due_on: null, owner_id: null }
  const NEW_WORDS = 'Their board meets on 4 Feb.'
  const kept = (change: Partial<StrategyUpdate> = {}) =>
    northwind({ choice: 'keep_old', will_save: NORTHWIND_NOW, ...change })
  const noneNow = () => kept({ now: { ...northwind().now, next_action: null } })

  it("opens Edit with the next action there now, not the draft's", () => {
    // The card has it in words only, so no day and nobody.
    expect(formOf(kept(), SAM)).toMatchObject({
      text: NORTHWIND_NOW,
      what: 'Call their CFO',
      dueOn: '',
      ownerId: '',
    })
    // Not their own one from before they kept it either.
    const before = kept({ next_action: { what: 'Call Jo', due_on: null, owner: JO } })
    expect(formOf(before, SAM)).toMatchObject({ what: 'Call their CFO', ownerId: '' })
    // With none there now, it opens empty and for them, as any update with no next action does.
    expect(formOf(noneNow(), SAM)).toMatchObject({ what: '', dueOn: '', ownerId: SAM.id })
  })

  it('stays kept after a change to the deal, which is saved with it', () => {
    const card = kept()
    const start = formOf(card, SAM)
    expect(
      editBody(card, start, { ...start, rating: '3', closeOn: '2027-05-31', place: 'focus' }),
    ).toEqual({
      version: 1,
      fields: { close_on: '2027-05-31', rating: 3, group: 'bd', focus: true },
    })
  })

  it('becomes their own, with the old words, when they change the next action', () => {
    const card = kept()
    const start = formOf(card, SAM)
    expect(
      editBody(card, start, { ...start, what: 'Call their CFO on Monday', dueOn: '2026-12-28' }),
    ).toEqual({
      version: 1,
      next_action: { what: 'Call their CFO on Monday', due_on: '2026-12-28', owner_id: null },
      choice: 'own',
      own_text: NORTHWIND_NOW,
    })
    // A person for the one there now makes it a next action of their own too, with its words.
    expect(editBody(card, start, { ...start, ownerId: JO.id })).toEqual({
      version: 1,
      next_action: { ...NOW_ACTION, owner_id: JO.id },
      choice: 'own',
      own_text: NORTHWIND_NOW,
    })
  })

  it("takes the next action there now along with new words, never the draft's", () => {
    const card = kept()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, text: NEW_WORDS })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NEW_WORDS,
      next_action: NOW_ACTION,
    })
    // Back to the draft's words, and still the next action Edit shows.
    expect(editBody(card, start, { ...start, text: NORTHWIND_DRAFT })).toEqual({
      version: 1,
      choice: 'draft',
      next_action: NOW_ACTION,
    })
  })

  it('keeps the next action there now when "What" is emptied', () => {
    const card = kept()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, what: '  ' })).toBeNull()
    expect(editBody(card, start, { ...start, what: '', rating: '3' })).toEqual({
      version: 1,
      fields: { rating: 3 },
    })
    expect(editBody(card, start, { ...start, what: '', text: NEW_WORDS })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NEW_WORDS,
      next_action: NOW_ACTION,
    })
  })

  it('with no next action there now, sends one only when they write it', () => {
    const card = noneNow()
    const start = formOf(card, SAM)
    // A person with no words is no next action: nothing to send, and it stays kept.
    expect(editBody(card, start, { ...start, ownerId: JO.id })).toBeNull()
    expect(editBody(card, start, { ...start, what: 'Call Jo' })).toEqual({
      version: 1,
      next_action: { what: 'Call Jo', due_on: null, owner_id: SAM.id },
      choice: 'own',
      own_text: NORTHWIND_NOW,
    })
    // New words alone send none: the API has no "no next action" to send.
    expect(editBody(card, start, { ...start, text: NEW_WORDS })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NEW_WORDS,
    })
  })
})
