/**
 * Edit's one change (PLAN-V38 T3-3): only what the person changed is sent, the draft's own words
 * stay the draft, a kept update with another change becomes their own, and a field put back to the
 * deal's own value takes their change away. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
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

  it('makes a kept update their own, with the old words, when anything else changes', () => {
    const kept = northwind({ choice: 'keep_old', will_save: NORTHWIND_NOW })
    const start = formOf(kept, SAM)
    expect(editBody(kept, start, { ...start, ownerId: JO.id })).toEqual({
      version: 1,
      next_action: { what: 'Send the Level 12 test fit', due_on: '2026-12-23', owner_id: JO.id },
      choice: 'own',
      own_text: NORTHWIND_NOW,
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
