/**
 * The words of Get email, Get phone and Save to HubSpot on Who to call (PLAN-V34 T5-5, choices 37
 * and 38). Plain values and functions, so the parts that draw them stay components only.
 */
import type { ContactPrice, ContactSaveOut, ContactsOffer } from '@/api/types'
import { formatNumber, pluralise } from '@/lib/format'

export type ContactKind = 'email' | 'phone'

const NAMES: Record<ContactKind, string> = { email: 'Get email', phone: 'Get phone' }

/** "Get email · 10 credits": the button says what a click costs. */
export function getWords(kind: ContactKind, price: ContactPrice): string {
  return `${NAMES[kind]} · ${pluralise(price.credits, 'credit')}`
}

/** While a click waits for its answer. */
export const LOOKING_UP = 'Looking up…'

/** A screen reader hears the start of a lookup once. */
export function lookingUpWords(kind: ContactKind, name: string): string {
  return `Looking up ${name}'s ${kind}.`
}

/** Why a kind's buttons are off for everyone. Null when they work. */
function offWords(kind: ContactKind, price: ContactPrice): string | null {
  if (!price.set_up) return `${NAMES[kind]} isn't connected here yet. Ask an admin.`
  if (price.used_up) return `This month's ${kind} credits are used up. Ask an admin.`
  return null
}

/**
 * Whether a kind's button works on this lead: set up, with credits left, and not held back (Get
 * email for a company in HubSpot, or that may be, until Levi's OK).
 */
export function canAsk(price: ContactPrice): boolean {
  return price.set_up && !price.used_up && !price.held_back
}

/**
 * The lines under the list: why a button is off, said once. A kind the server holds back for this
 * lead says why in its own words. `canSave`: the person may send to HubSpot, so Save to HubSpot's
 * wait concerns them.
 */
export function offerNotes(offer: ContactsOffer, canSave: boolean): string[] {
  const notes = [
    offWords('email', offer.email),
    offer.email.held_back,
    offWords('phone', offer.phone),
    offer.phone.held_back,
  ]
  if (canSave && offer.save.waiting_for) notes.push(`Save to HubSpot: ${offer.save.waiting_for}`)
  return notes.filter((note): note is string => typeof note === 'string' && note !== '')
}

/** Where an email came from, and how sure Core Signal is: "Core Signal, 95%". */
export function emailSource(confidence: string | null): string {
  return confidence ? `Core Signal, ${confidence}` : 'Core Signal'
}

export const NO_EMAIL = 'Core Signal has no email for them.'
export const NO_PHONE = 'Signal Hire has no phone for them.'
export const PHONE_FAILED = "Signal Hire couldn't look up their phone. Try again later."

// --- Save to HubSpot ----------------------------------------------------------------------------

export const SAVE = 'Save to HubSpot'
export const SAVE_AGAIN = 'Save again'
export const SEND_COMPANY_FIRST = 'Send the company first'
export const SAVING = 'Saving to HubSpot…'
export const UNDO = 'Undo'
export const OPEN_IN_HUBSPOT = 'Open in HubSpot'

/** The hold's line, counting down: "Saving Jo Sample to HubSpot in 5 s." */
export function holdWords(name: string, seconds: number): string {
  return `Saving ${name} to HubSpot in ${formatNumber(seconds)} s.`
}

/** True once HubSpot has the person, linked to the company: no second save. */
export function isSaved(out: ContactSaveOut | undefined): boolean {
  return out?.outcome === 'saved' || out?.outcome === 'already_in_hubspot'
}

/** What happened, said once. A failed or unsure save says why, in HubSpot's words. */
export function savedWords(out: ContactSaveOut): string {
  switch (out.outcome) {
    case 'saved':
      return 'Saved to HubSpot and linked to the company.'
    case 'already_in_hubspot':
      return 'Already in HubSpot: their contact is linked to the company now, and kept as it was.'
    case 'uncertain':
      return out.detail ?? "HubSpot didn't answer. Check HubSpot before you save again."
    case 'failed':
      return out.detail ? `Not saved. ${out.detail}` : 'Not saved. Try again.'
  }
}
