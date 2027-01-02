/**
 * The words of "Speak it" on the booking form (PLAN-V41 T2-9, choice 25), and how it says what it
 * filled in. The questions ("Which Jo?") are the server's own. **TBC at Al-khair's look**, but for
 * the plan's own two: "Speak it" and "Fill it in".
 */
import type { PastedPlatform } from './start'
import type { Filled, Heard } from './speak'
import { ABOUT, ADD_TO_INVITE, PLATFORM_NAMES } from './words'

export const SPEAK_IT = 'Speak it'
export const FILL_IT_IN = 'Fill it in'
/** Puts the small box away. Its name says which box: the form has a close button of its own. */
export const CLOSE_BOX = 'Close'
export const CLOSE_BOX_NAME = 'Close the box'

/** Beside the button on a phone. Then how, once the small box is open. */
export const SAY_WHAT = 'Say who, when and where.'
export const KEYBOARD_MIC = "Use your keyboard's mic, or type."
/** On a laptop, as the pointer rests on the button. The names are made up. */
export const SAY_LIKE = 'Like: Jo at Acme, Tuesday at 10 on Teams, about the test fit.'
/** Over the small box. */
export const BOX_LABEL = "Who, when, where and what it's about"

/** As the voice bar says it, while the command step reads the words. */
export const WORKING = 'Working it out'

// --- What it filled in -----------------------------------------------------------------------------

const PARTS: Readonly<Record<Filled, string>> = {
  who: 'who',
  company: 'the company',
  when: 'when',
  length: 'how long',
  where: 'where',
  about: "what it's about",
}

/** "who, when and where". */
function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`
}

/** What to do next: the last sentence of the line. */
export const CHECK_IT = 'Check it before you book.'
export const PICK_WHO = 'Pick who you mean.'
export const PICK_WHICH = 'Pick the company.'
export function pasteLink(platform: PastedPlatform): string {
  return `Paste the ${PLATFORM_NAMES[platform]} link.`
}

/** Words that fit no box of their own are kept in "What it's about". */
export const REST_IS_KEPT = `The rest is in “${ABOUT}”.`
export const ALL_IS_KEPT = `Your words are in “${ABOUT}”.`
/** Right after "what it's about", which needs no second mention. */
export const REST_IS_THERE = 'The rest is there too.'
export const NO_ROOM = 'It is full, so the end was left out.'
/** So nothing that nobody has read yet goes to the client. */
export const NOT_SHARED = `“${ADD_TO_INVITE}” is off now.`

function restWords(filled: readonly Filled[]): string {
  if (filled.length === 0) return ALL_IS_KEPT
  return filled.includes('about') ? REST_IS_THERE : REST_IS_KEPT
}

/** "Filled in who, when and where. Check it before you book." */
export function filledWords(heard: Heard): string {
  const { filled, question, note, needsLink } = heard
  const next =
    question !== null
      ? question.about === 'person'
        ? PICK_WHO
        : PICK_WHICH
      : (note ?? (needsLink === null ? CHECK_IT : pasteLink(needsLink)))
  const lines = [
    filled.length > 0 ? `Filled in ${listed(filled.map((part) => PARTS[part]))}.` : null,
    heard.rest ? restWords(filled) : null,
    heard.cut ? NO_ROOM : null,
    heard.unshared ? NOT_SHARED : null,
    next,
  ]
  return lines.filter(Boolean).join(' ')
}

// --- What went wrong, with what to do --------------------------------------------------------------

export const NOTHING_HEARD = "We didn't hear anything. Say who, when and where."
export const NOT_UNDERSTOOD = "We couldn't make that out. Say it again, or fill in the boxes."
/** It was read, and there was nothing in it for the form. */
export const NOTHING_FOR_IT = 'Nothing in that was for the form. Say who, when and where.'
export const TOO_LONG = "That's too long to read at once. Make it shorter, then press Fill it in."
export const TOO_MANY = "That's a lot in one minute. Your words are kept. Try again in a moment."
export const TOO_SLOW = 'That took too long. Your words are kept. Try again.'
/** The words never got there: "You're offline. Your words are kept. Try again." */
export function notSent(title: string): string {
  return `${title}. Your words are kept. Try again.`
}
export const SPEAKING_OFF =
  "This isn't available now. Your words are kept: fill in the boxes by hand."

// --- Who it isn't sure of --------------------------------------------------------------------------

/** When the server asked with no words of its own. */
export function whichOne(name: string): string {
  return `Which ${name}?`
}
/** As the server says it of a person ("…at Northwind. Pick the person, or leave them out."). */
export function noSuchCompany(name: string): string {
  return `We couldn't find '${name}' in HubSpot. Pick the company, or leave it out.`
}
/** The way out of a person, or a company, that can't be found: the form goes on without. */
export const LEAVE_THEM_OUT = 'Leave them out'
export const LEAVE_IT_OUT = 'Leave it out'
