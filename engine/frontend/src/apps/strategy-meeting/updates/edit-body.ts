/**
 * Edit's form, as plain data (PLAN-V38 T3-3): what it starts with, and the one change it sends
 * (`PATCH /strategy-meeting/updates/{project_id}`). Only what the person changed is sent, so a
 * field they left alone never becomes their change. No screen here, so each case is tested on its
 * own (`edit-body.test.ts`).
 *
 * - **The words:** the draft's own words are the draft; anything else is their own (`own`).
 * - **The next action:** their own, the draft's (an emptied "What" goes back to it), or none ("No
 *   next action", `no_next_action`: a save then keeps none, never the draft's). Never a next action
 *   and none in one change: the server refuses both.
 * - **A kept update** (T3-5) keeps the words and the next action there now (`now.action`, with its
 *   day and person), so Edit opens with both, or with "No next action" when there is none. New
 *   words, a next action of their own, or "No next action" make it their own: it then sends the
 *   next action Edit shows, or none, so the draft's never takes the kept one's place. An emptied
 *   "What" keeps the one there now. A change to the deal alone keeps it kept, and is saved with it.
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
  /** "No next action": a save keeps none, never the draft's. */
  none: boolean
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

/**
 * What Edit opens with: the words a save would keep, and every field as it will be saved. On a kept
 * update, that is the next action there now, with its day and person, or "No next action" when
 * there is none. With "No next action" picked, the draft's stays behind it, for when it is unpicked.
 */
export function formOf(card: StrategyUpdate, me: StrategyPerson | null): EditForm {
  const kept = card.choice === 'keep_old'
  const action = kept ? (card.now.action ?? null) : (card.next_action ?? card.draft.next_action)
  // A kept update with nothing there now keeps none. One too long to keep here (HubSpot keeps it)
  // has no parts, but is there.
  const none = kept ? !card.now.action && !card.now.next_action : card.no_next_action === true
  const rating = mine(card, 'rating')?.value_int ?? card.rating
  return {
    text: card.will_save,
    none,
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
  const kept = card.choice === 'keep_old'
  // An emptied "What" is no next action of their own: back to the draft's, or on a kept update
  // the one there now (its placeholder shows it).
  const what = form.what.trim() || (kept ? start.what.trim() : '')
  const action = what ? { what, due_on: form.dueOn || null, owner_id: form.ownerId || null } : null
  const actionChanged =
    what !== start.what.trim() || form.dueOn !== start.dueOn || form.ownerId !== start.ownerId
  const noneChanged = form.none !== start.none
  // A next action of their own, in words.
  const theirs = !form.none && actionChanged && action !== null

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
  if (Object.keys(fields).length > 0) body.fields = fields
  if (undo.length > 0) body.undo_fields = undo

  const text = form.text.trim()
  const textChanged = text !== start.text.trim()
  // A kept update stays kept after a change to the deal. New words, a next action of their own, or
  // "No next action" make it their own.
  const leavesKept = kept && (textChanged || theirs || (form.none && noneChanged))
  if (textChanged || leavesKept) {
    if (text === card.draft.text.trim()) {
      if (card.choice !== 'draft') body.choice = 'draft'
    } else {
      body.choice = 'own'
      body.own_text = text
    }
  }
  if (form.none) {
    // A kept update that leaves keeps its none too, so the draft's never takes its place.
    if (noneChanged || leavesKept) body.no_next_action = true
  } else if (kept) {
    // It takes the next action Edit shows with it, day and person too, or the draft's would take
    // the kept one's place. One too long to keep here has no parts to send back, so a save then
    // takes the draft's, if it has one.
    if (leavesKept && action !== null) body.next_action = action
  } else if (actionChanged) {
    body.next_action = action // null: back to the draft's
  } else if (noneChanged) {
    body.next_action = null // "No next action" unpicked: back to the draft's, which Edit shows
  }
  return Object.keys(body).length > 1 ? body : null
}
