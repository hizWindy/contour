/**
 * Edit's form, as plain data (PLAN-V38 T3-3): what it starts with, and the one change it sends
 * (`PATCH /strategy-meeting/updates/{project_id}`). Only what the person changed is sent, so a
 * field they left alone never becomes their change. No screen here, so each case is tested on its
 * own (`edit-body.test.ts`).
 *
 * - **The words:** the draft's own words are the draft; anything else is their own (`own`). A kept
 *   update with another change becomes their own, with the old words, because keeping the old one
 *   keeps everything as it is.
 * - **The deal's dates and rating:** back to the deal's own value takes their change away
 *   (`undo_fields`), so nothing is written for it.
 * - **Its place on the list:** the server keeps a group or Focus follow-up only where it differs
 *   from the list's own.
 */
import type {
  StrategyDealFields,
  StrategyPerson,
  StrategyUpdate,
  StrategyUpdateEdit,
  StrategyUpdateField,
} from '@/api/hooks/strategy-updates'

/** Its place on the list: BD, BD's Focus follow-up, CR, or off the list. */
export type Place = 'bd' | 'focus' | 'cr' | 'off'

export interface EditForm {
  text: string
  what: string
  /** YYYY-MM-DD, or empty for no day. */
  dueOn: string
  /** An account's id, or empty for nobody. */
  ownerId: string
  place: Place
  strategyOn: string
  closeOn: string
  /** "1" to "5", or empty. */
  rating: string
}

type DealField = StrategyUpdateField['field']

function mine(card: StrategyUpdate, field: DealField): StrategyUpdateField | undefined {
  return card.fields.find((item) => item.source === 'rep' && item.field === field)
}

/** Where the list has it now, without the person's change. */
export function listPlace(card: StrategyUpdate): Place {
  if (card.group === 'cr') return 'cr'
  return card.focus ? 'focus' : 'bd'
}

/** Where it will be once saved: the person's change, or the list's own place. */
export function placeOf(card: StrategyUpdate): Place {
  if (mine(card, 'take_off')?.value_flag) return 'off'
  const group = mine(card, 'group')?.value_text ?? card.group
  if (group === 'cr') return 'cr'
  return (mine(card, 'focus')?.value_flag ?? card.focus) ? 'focus' : 'bd'
}

/** What Edit opens with: the words a save would keep, and every field as it will be saved. */
export function formOf(card: StrategyUpdate, me: StrategyPerson | null): EditForm {
  const action = card.next_action ?? card.draft.next_action
  const rating = mine(card, 'rating')?.value_int ?? card.rating
  return {
    text: card.will_save,
    what: action?.what ?? '',
    dueOn: action?.due_on ?? '',
    ownerId: action ? (action.owner?.id ?? '') : (me?.id ?? ''),
    place: placeOf(card),
    strategyOn: mine(card, 'strategy_on')?.value_on ?? card.strategy_on ?? '',
    closeOn: mine(card, 'close_date')?.value_on ?? card.close_on ?? '',
    rating: rating === null ? '' : String(rating),
  }
}

/** The change to send, or `null` when nothing changed. */
export function editBody(
  card: StrategyUpdate,
  start: EditForm,
  form: EditForm,
): StrategyUpdateEdit | null {
  const body: StrategyUpdateEdit = { version: card.version }
  const actionChanged =
    form.what !== start.what || form.dueOn !== start.dueOn || form.ownerId !== start.ownerId
  if (actionChanged) {
    const what = form.what.trim()
    body.next_action = what
      ? { what, due_on: form.dueOn || null, owner_id: form.ownerId || null }
      : null
  }

  const fields: StrategyDealFields = {}
  const undo: DealField[] = []
  const day = (
    name: 'strategy_on' | 'close_date',
    key: 'strategy_on' | 'close_on',
    value: string,
    was: string,
    deal: string | null,
  ) => {
    if (value === was) return
    if (value === (deal ?? '') && mine(card, name)) undo.push(name)
    else fields[key] = value || null
  }
  day('strategy_on', 'strategy_on', form.strategyOn, start.strategyOn, card.strategy_on)
  day('close_date', 'close_on', form.closeOn, start.closeOn, card.close_on)
  if (form.rating !== start.rating) {
    const deal = card.rating === null ? '' : String(card.rating)
    if (form.rating === deal && mine(card, 'rating')) undo.push('rating')
    else fields.rating = form.rating ? Number(form.rating) : null
  }
  if (form.place !== start.place) {
    if (form.place === 'off') {
      fields.take_off = true
    } else {
      fields.group = form.place === 'cr' ? 'cr' : 'bd'
      if (form.place !== 'cr') fields.focus = form.place === 'focus'
      if (start.place === 'off') fields.take_off = false
    }
  }
  const dealChanged = Object.keys(fields).length > 0 || undo.length > 0
  if (Object.keys(fields).length > 0) body.fields = fields
  if (undo.length > 0) body.undo_fields = undo

  const text = form.text.trim()
  const textChanged = text !== start.text.trim()
  // Keeping the old one keeps everything: another change makes the old words their own.
  if (textChanged || (card.choice === 'keep_old' && (actionChanged || dealChanged))) {
    if (text === card.draft.text.trim()) {
      if (card.choice !== 'draft') body.choice = 'draft'
    } else {
      body.choice = 'own'
      body.own_text = text
    }
  }
  return Object.keys(body).length > 1 ? body : null
}
