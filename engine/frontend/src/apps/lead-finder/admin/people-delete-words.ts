/**
 * Admin, People: Delete and Restore's words (PLAN-V37 "Words on screen", Part 2; choices 11 to
 * 14). The screens take their words from here, and `people-delete.test.tsx` checks them against
 * the plan, word for word.
 */
import type { Person } from '@/api/hooks'
import { formatShortDate } from '@/lib/format'
import { firstName } from '@/shell/home-words'

export const DELETE = 'Delete'
export const CANCEL = 'Cancel'
export const UNDO = 'Undo'
export const RESTORE = 'Restore'

/** What Delete does, said in its one confirm (choice 12). */
export const DELETE_WORDS =
  "They're signed out now and can't sign in. Their calls, notes and claims stay, with their name. You can restore them from Deleted."

/** "Delete Jo Sample?" */
export function deleteTitle(name: string): string {
  return `Delete ${name}?`
}

/** "Jo Sample is deleted.", with Undo. */
export function deletedWords(name: string): string {
  return `${name} is deleted.`
}

/** After Restore or Undo. Not in the plan's words (decided in the lane, TBC). */
export function restoredWords(name: string): string {
  return `${name} is restored.`
}

/** The folded list's title: "Deleted (2)". */
export function deletedTitle(count: number): string {
  return `Deleted (${String(count)})`
}

/** "Deleted 9 Dec by Al-khair", or "Deleted 9 Dec" when sign-in was off. */
export function deletedLine(at: string, by?: string | null): string {
  const day = formatShortDate(at)
  return by ? `Deleted ${day} by ${firstName(by)}` : `Deleted ${day}`
}

/** Add person's offer for a deleted person's email (choice 14): "Restore Jo instead". */
export function restoreInstead(name: string): string {
  return `Restore ${firstName(name)} instead`
}

/** A deleted person is in Deleted, and only there (choice 13). */
export function isDeleted(person: Person): boolean {
  return Boolean(person.deleted_at)
}

/**
 * Nobody deletes their own account or the Platform admin's (choice 11), as for switching off. A
 * deleted person is restored, not deleted again.
 */
export function canDelete(person: Person, self: boolean): boolean {
  return !self && person.role !== 'platform_admin' && !isDeleted(person)
}

/** The deleted person who had this email, for Add person's "Restore Jo instead". */
export function deletedWithEmail(people: readonly Person[], email: string): Person | undefined {
  const wanted = email.trim().toLowerCase()
  if (wanted === '') return undefined
  return people.find((person) => isDeleted(person) && person.email.toLowerCase() === wanted)
}
