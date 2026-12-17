/**
 * Edit's one change (PLAN-V38 T3-3): only what the person changed is sent, the draft's own words
 * stay the draft, "No next action" keeps none and never the draft's, a kept update keeps the words
 * and the next action there now (T3-5), and a field put back to the deal's own value takes their
 * change away. Made-up names only.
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
      none: false,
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

describe('"No next action" (T3-5): none, never the draft\'s', () => {
  it('sends it alone, as a next action and none in one change are refused', () => {
    const card = northwind()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, none: true })).toEqual({
      version: 1,
      no_next_action: true,
    })
    // What was typed before it was picked doesn't go with it.
    expect(editBody(card, start, { ...start, what: 'Call Jo', none: true })).toEqual({
      version: 1,
      no_next_action: true,
    })
    // With new words too.
    expect(editBody(card, start, { ...start, text: 'Board meets on 4 Feb.', none: true })).toEqual({
      version: 1,
      choice: 'own',
      own_text: 'Board meets on 4 Feb.',
      no_next_action: true,
    })
  })

  it("opens picked, with the draft's behind it, and unpicked goes back to the draft's", () => {
    const card = northwind({ no_next_action: true })
    const start = formOf(card, SAM)
    expect(start).toMatchObject({ none: true, what: 'Send the Level 12 test fit' })
    expect(editBody(card, start, start)).toBeNull()
    expect(editBody(card, start, { ...start, none: false })).toEqual({
      version: 1,
      next_action: null,
    })
    expect(editBody(card, start, { ...start, none: false, what: 'Call Jo' })).toEqual({
      version: 1,
      next_action: { what: 'Call Jo', due_on: '2026-12-23', owner_id: SAM.id },
    })
    // Still none, with new words: nothing more to say about the next action.
    expect(editBody(card, start, { ...start, text: 'Board meets on 4 Feb.' })).toEqual({
      version: 1,
      choice: 'own',
      own_text: 'Board meets on 4 Feb.',
    })
  })
})

describe('A kept update (T3-5): the words and the next action there now', () => {
  // The one there now, in parts: the last save's day and person.
  const NOW_ACTION = { what: 'Call their CFO', due_on: '2027-01-08', owner_id: SAM.id }
  const NEW_WORDS = 'Their board meets on 4 Feb.'
  const kept = (change: Partial<StrategyUpdate> = {}) =>
    northwind({ choice: 'keep_old', will_save: NORTHWIND_NOW, ...change })
  const noneNow = () => kept({ now: { ...northwind().now, next_action: null, action: null } })

  it("opens Edit with the next action there now, day and person too, not the draft's", () => {
    expect(formOf(kept(), SAM)).toMatchObject({
      text: NORTHWIND_NOW,
      none: false,
      what: 'Call their CFO',
      dueOn: '2027-01-08',
      ownerId: SAM.id,
    })
    // Not their own one from before they kept it, nor their "No next action" either.
    const before = kept({
      next_action: { what: 'Call Jo', due_on: null, owner: JO },
      no_next_action: true,
    })
    expect(formOf(before, SAM)).toMatchObject({ none: false, what: 'Call their CFO' })
    // With none there now, it opens on "No next action".
    expect(formOf(noneNow(), SAM)).toMatchObject({ none: true, what: '', dueOn: '' })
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

  it("sends the next action there now back, in parts, with new words, never the draft's", () => {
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

  it('becomes their own, with the old words, when they change the next action', () => {
    const card = kept()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, what: 'Call their CFO on Monday' })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NORTHWIND_NOW,
      next_action: { ...NOW_ACTION, what: 'Call their CFO on Monday' },
    })
    expect(editBody(card, start, { ...start, ownerId: JO.id, dueOn: '' })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NORTHWIND_NOW,
      next_action: { what: 'Call their CFO', due_on: null, owner_id: JO.id },
    })
  })

  it('becomes their own with no next action when they pick it', () => {
    const card = kept()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, none: true })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NORTHWIND_NOW,
      no_next_action: true,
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

  it('with none there now, keeps none, unless they write one', () => {
    const card = noneNow()
    const start = formOf(card, SAM)
    expect(editBody(card, start, { ...start, rating: '3' })).toEqual({
      version: 1,
      fields: { rating: 3 },
    })
    expect(editBody(card, start, { ...start, text: NEW_WORDS })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NEW_WORDS,
      no_next_action: true,
    })
    expect(editBody(card, start, { ...start, none: false, what: 'Call Jo' })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NORTHWIND_NOW,
      next_action: { what: 'Call Jo', due_on: null, owner_id: SAM.id },
    })
    // Unpicked with nothing written: nothing changes, so it stays kept.
    expect(editBody(card, start, { ...start, none: false })).toBeNull()
  })

  it('has no parts to send back for one too long to keep here', () => {
    const long = 'Call their CFO. '.repeat(40).trim()
    const card = kept({ now: { ...northwind().now, next_action: long, action: null } })
    const start = formOf(card, SAM)
    expect(start).toMatchObject({ none: false, what: '' })
    expect(editBody(card, start, { ...start, text: NEW_WORDS })).toEqual({
      version: 1,
      choice: 'own',
      own_text: NEW_WORDS,
    })
  })
})
