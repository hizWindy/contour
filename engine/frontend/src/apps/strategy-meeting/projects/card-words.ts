/**
 * The words of a "Talk about these first" card's button, its small form and its save (PLAN-V40
 * choices 45 and 46, "The words"). The plan's where it has them, else this step's own. Every word
 * is Al-khair's to change at the look.
 */
import type { StrategySaveResult } from '@/api/hooks/strategy-updates'
import { formatDate } from '@/lib/format'
import type { CardChange, CardFix } from './card-fix'

/** A card's one button, by its first reason. */
export const FIX_WORDS: Record<CardFix['kind'], string> = {
  date: 'Set a new date',
  prep: 'Prep a call',
  action: 'Open the action',
  next_action: 'Add a next action',
}

/**
 * A button's full name, and its form's, for a screen reader on a row of cards: "Set a new date:
 * Northwind".
 */
export function fixLabel(kind: CardFix['kind'], name: string): string {
  return `${FIX_WORDS[kind]}: ${name}`
}

export const SAVE = 'Save'
export const CHECKING = 'Checking…'
export const CANCEL = 'Cancel'
export const UNDO = 'Undo'

/** The date form: "New Strategy by" or "New Contract by", as the row's date is. */
export function newDateLabel(label: string): string {
  return `New ${label}`
}
export const PICK_A_DATE = 'Pick a date first.'
/** "Strategy by is already 29 Dec 2026." */
export function sameDateWords(label: string, on: string): string {
  return `${label} is already ${formatDate(on)}.`
}

/** The next action form. */
export const WHAT = 'What'
export const WHAT_EXAMPLE = 'For example: send the proposal'
export const BY_WHEN = 'By when'
export const WHO = 'Who'
export const NOBODY = 'Nobody'
export const YOU = '(you)'
export const SAY_WHAT = 'Say what the next action is first.'

/** The 5 seconds: what will go, then the clock. "Northwind: Strategy by will be 15 Jan 2027." */
export function holdTitle(name: string, change: CardChange): string {
  return change.kind === 'date'
    ? `${name}: ${change.label} will be ${formatDate(change.on)}.`
    : `${name}: the next action will be “${change.what.trim()}”.`
}
export function holdWords(seconds: number): string {
  return `Saving in ${String(seconds)} s. Nothing has been saved yet.`
}

/** On the card while its save waits or runs: "New Strategy by: 15 Jan 2027. Saving…" */
export function waitingWords(change: CardChange): string {
  return change.kind === 'date'
    ? `${newDateLabel(change.label)}: ${formatDate(change.on)}. Saving…`
    : `Next action: ${change.what.trim()}. Saving…`
}

/** Where a card's save landed, by the field map. */
export const SAVED_WHERE: Record<
  NonNullable<StrategySaveResult['items'][number]['where']>,
  string
> = {
  hubspot: 'Saved to HubSpot.',
  contour: 'Saved in Contour HQ.',
}

/** "Northwind: Strategy by is now 15 Jan 2027. Saved in Contour HQ." */
export function savedWords(
  name: string,
  change: CardChange,
  where: StrategySaveResult['items'][number]['where'],
): string {
  const what =
    change.kind === 'date'
      ? `${name}: ${change.label} is now ${formatDate(change.on)}.`
      : `Next action added for ${name}.`
  return where ? `${what} ${SAVED_WHERE[where]}` : what
}

/** A save that was refused, over the server's own words: "Northwind: Strategy by wasn't saved." */
export function notSavedTitle(name: string, change: CardChange): string {
  return change.kind === 'date'
    ? `${name}: ${change.label} wasn't saved.`
    : `${name}: the next action wasn't saved.`
}
export const NOTHING_CHANGED = 'Nothing was changed. Try again.'
