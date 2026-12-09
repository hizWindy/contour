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
/** One address, as the server checks it: something, an @, then a domain with a dot. */
const ADDRESS = /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/
/** What may sit between addresses in a paste: commas, semicolons and spaces. */
export const BETWEEN = /[,;\s]+/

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

/** The warning for addresses outside Contour that aren't saved yet (PLAN-V37 choice 22). */
export function outsideWords(addresses: readonly string[]): string {
  if (addresses.length === 1) {
    return `${addresses[0] ?? ''} isn't a Contour address. Check it before you save.`
  }
  const named = `${addresses.slice(0, -1).join(', ')} and ${addresses.at(-1) ?? ''}`
  return `${named} aren't Contour addresses. Check them before you save.`
}

/**
 * Whose email the add box may suggest: the people in People who can sign in (PLAN-V37 choice 22).
 * A switched-off person is left out; so is a deleted one, whose sign-in Delete switches off
 * (Part 2). One small rule, so it can grow.
 */
export function suggestedPeople(people: readonly Person[]): Person[] {
  return people.filter((person) => person.active)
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
  /** What stays in the box: from the first address that couldn't be added. */
  left: string
  /** Why something wasn't added, in plain words, or null. */
  problem: string | null
}

/**
 * Adds every address in `text` (one, or a paste with commas, semicolons or spaces between them),
 * each in lower case and once, up to `max`. It stops at the first address that isn't one, or at
 * the limit, and leaves the rest in the box. One already on the list is skipped, and said.
 */
export function addAddresses(list: readonly string[], text: string, max: number): Added {
  const next = [...list]
  const parts = text
    .split(BETWEEN)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
  let problem: string | null = null
  for (const [index, address] of parts.entries()) {
    const rest = parts.slice(index).join(', ')
    if (!ADDRESS.test(address)) {
      return { list: next, left: rest, problem: `${address} isn't an email address.` }
    }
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
