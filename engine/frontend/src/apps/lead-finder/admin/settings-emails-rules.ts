/**
 * The rules and words of the run email's row in Settings → Runs (PLAN-V37 T4-2, choices 21 to
 * 23): what a paste adds, which people the add box suggests, and the warning for an address outside
 * Contour. Pure, so the tests can call each one. The row itself is `settings-emails.tsx`.
 */
import type { Person } from '@/api/hooks'
import type { SettingField } from '@/api/types'

export const ADD_EMAIL = 'Add an email'
export const NO_ONE = 'No one gets the run email.'
export const SEND_TEST = 'Send a test'
export const ADD_HINT = 'Press Enter or type a comma to add one.'
export const SAVE_FIRST = 'Save first: the test goes to the saved list.'

/** The most addresses when the server doesn't say: Resend's limit for one email. */
const MAX_FALLBACK = 20
/** The most suggestions under the box. */
const SUGGESTIONS_MAX = 6
/**
 * Contour's own email domain, as the server's `internal_email_domains` starts (TBC: the server
 * doesn't send its list to the page yet). An address outside it gets a warning, never a block.
 */
const CONTOUR_DOMAINS: readonly string[] = ['contourinteriors.com.au']
/**
 * One address, as the server checks it: something, an @, then a domain with a dot, with no quote
 * (PLAN-V37 T4-3).
 */
const ADDRESS = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/
/** The longest email address there is, as the server takes it. */
export const ADDRESS_MAX = 254
/**
 * A control or invisible character (NUL, a zero-width space, a right-to-left mark), a line or
 * paragraph separator, or one with no letter at all: the server refuses each (PLAN-V37 T4-3).
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}\p{Cn}]/u
const HIDDEN_ALL = new RegExp(HIDDEN.source, 'gu')
/** What may sit between addresses in a paste: commas, semicolons and spaces. */
export const BETWEEN = /[,;\s]+/
/** One piece of a paste, with where it starts: everything between the commas, semicolons and spaces. */
const PIECE = /[^,;\s]+/g
/** The most of an address the words repeat, as the server's. */
const SHOWN_MAX = 60
/** The most addresses the warning names, so a screen reader doesn't read a long list each time. */
const NAMED_MAX = 3

/** Whether the text is one email address, as the server takes it. */
export function isAddress(text: string): boolean {
  const address = text.trim()
  return address.length <= ADDRESS_MAX && !HIDDEN.test(address) && ADDRESS.test(address)
}

function shortened(text: string): string {
  return text.length <= SHOWN_MAX ? text : `${text.slice(0, SHOWN_MAX - 1)}…`
}

/** Why a piece of text isn't an address, in the server's words, or null when it is one. */
export function addressProblem(text: string): string | null {
  if (HIDDEN.test(text)) {
    const seen = shortened(text.replace(HIDDEN_ALL, ''))
    return `${seen} has a character that can't be saved, like a hidden space. Type the address again.`
  }
  if (text.length > ADDRESS_MAX) {
    return `${shortened(text)} is too long for an email address: ${String(ADDRESS_MAX)} characters at most.`
  }
  return ADDRESS.test(text) ? null : `${shortened(text)} isn't an email address.`
}

export function isContourAddress(address: string): boolean {
  const domain = address.slice(address.lastIndexOf('@') + 1).toLowerCase()
  return CONTOUR_DOMAINS.includes(domain)
}

/** The most addresses this list takes: the field's `max`. */
export function emailsMax(field: SettingField): number {
  return typeof field.max === 'number' ? field.max : MAX_FALLBACK
}

export function maxWords(max: number): string {
  return `${String(max)} at most.`
}

/** A list setting's value as a list: anything else is an empty list. */
export function asList(value: SettingField['value']): string[] {
  return Array.isArray(value) ? value : []
}

/** How many addresses, in words: "No one", "1 address", "3 addresses". */
export function addressWords(count: number): string {
  if (count === 0) return 'No one'
  return count === 1 ? '1 address' : `${String(count)} addresses`
}

export function testSentWords(count: number, loggedOnly: boolean): string {
  const sent = `Test email sent to ${count === 1 ? '1 address' : `${String(count)} addresses`}.`
  return loggedOnly ? `${sent} This server writes emails to its log, so nothing left it.` : sent
}

/**
 * The warning for addresses outside Contour that aren't saved yet (PLAN-V37 choice 22). It names 3
 * at most, then "and 2 more", as a screen reader says it again on each change (T4-3).
 */
export function outsideWords(addresses: readonly string[]): string {
  if (addresses.length === 1) {
    return `${addresses[0] ?? ''} isn't a Contour address. Check it before you save.`
  }
  const named =
    addresses.length > NAMED_MAX
      ? `${addresses.slice(0, NAMED_MAX).join(', ')} and ${String(addresses.length - NAMED_MAX)} more`
      : `${addresses.slice(0, -1).join(', ')} and ${addresses.at(-1) ?? ''}`
  return `${named} aren't Contour addresses. Check them before you save.`
}

/**
 * Whose email the add box may suggest: the people in People who can sign in (PLAN-V37 choice 22).
 * A switched-off person is left out; so is a deleted one, whose sign-in Delete switches off
 * (Part 2). One small rule, so it can grow.
 */
export function suggestedPeople(people: readonly Person[]): Person[] {
  return people.filter((person) => person.active && !person.deleted_at)
}

/** Up to 6 people whose name or email holds what was typed, and who aren't on the list yet. */
export function matchingPeople(
  people: readonly Person[],
  typed: string,
  list: readonly string[],
): Person[] {
  const wanted = typed.trim().toLowerCase()
  if (!wanted) return []
  return suggestedPeople(people)
    .filter((person) => !list.includes(person.email.toLowerCase()))
    .filter(
      (person) =>
        person.email.toLowerCase().includes(wanted) || person.name.toLowerCase().includes(wanted),
    )
    .slice(0, SUGGESTIONS_MAX)
}

export interface Added {
  /** The list with what could be added. */
  list: string[]
  /** What stays in the box: from the first address that couldn't be added, as it was typed. */
  left: string
  /** Why something wasn't added, in plain words, or null. */
  problem: string | null
}

/**
 * Adds every address in `text` (one, or a paste with commas, semicolons or spaces between them),
 * each in lower case and once, up to `max`. It stops at the first address that isn't one, or at
 * the limit, and leaves the rest in the box as it was typed (PLAN-V37 T4-3: "Ben S" stays "Ben
 * S"). One already on the list is skipped, and said.
 */
export function addAddresses(list: readonly string[], text: string, max: number): Added {
  const next = [...list]
  let problem: string | null = null
  let first = true
  for (const piece of text.matchAll(PIECE)) {
    // At the first piece, the whole text stays as it was; later, from this piece on.
    const rest = first ? text : text.slice(piece.index).trim()
    first = false
    const wrong = addressProblem(piece[0])
    if (wrong) return { list: next, left: rest, problem: wrong }
    const address = piece[0].toLowerCase()
    if (next.includes(address)) {
      problem = `${address} is already on the list.`
      continue
    }
    if (next.length >= max) {
      return { list: next, left: rest, problem: maxWords(max) }
    }
    next.push(address)
  }
  return { list: next, left: '', problem }
}
