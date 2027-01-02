/**
 * The words of the thank-you email after a meeting (PLAN-V41 T3-4, choice 36). The plan's own are
 * "Thank-you email", "Check it, then send it from Outlook." and the two buttons, and the server
 * writes where it is from and what was left out. The rest is a first draft, Al-khair's to change at
 * his look (TBC).
 */
import { toApiProblem } from '@/api/client'
import { readBackDay } from '@/apps/assistant/card/draft'
import { melbourneDate } from '@/lib/format'

export const THANK_YOU = 'Thank-you email'
export const CHECK_IT = 'Check it, then send it from Outlook.'
export const SUBJECT = 'Subject'
export const EMAIL = 'Email'
export const TRY_AGAIN = 'Try again'

/** Who it greets: "To Jo Sample, Northwind". Never their address. */
export function toWords(personName: string | null, companyName: string | null): string | null {
  const who = [personName, companyName].map((name) => name?.trim()).filter(Boolean)
  return who.length > 0 ? `To ${who.join(', ')}` : null
}

/** Who the work line names before the draft says: "Writing the thank-you email to the client". */
export const THE_CLIENT = 'the client'

/** An email is there already, and newer notes are going in. */
export const NEWER_NOTES = 'Your newest notes are going in. The email below is from before them.'

/** Said once for a screen reader, when it comes while the page is open. */
export const IT_IS_HERE = 'The thank-you email is ready.'

/** Its task is in HubSpot, in place of "Make it a task": "Task added, due Mon 4 Jan" (T2-11). */
export function taskAddedWords(due: string, today: string = melbourneDate()): string {
  return `Task added, due ${readBackDay(due, today)}`
}

/** A box left with nothing in it. */
export const WORDS_ARE_BACK = "It can't be empty, so the last words are back."

export const LOADING = 'Loading the thank-you email.'
export const LOAD_FAILED = "The thank-you email couldn't be loaded."
/** The row said there was one, and there is none now. */
export const NONE_NOW = 'There is no thank-you email for this meeting now.'

/** A save that failed once the page was gone, for a toast: why, and where the words are. */
export function leftNotSavedWords(error: unknown): { title: string; description: string } {
  const why = toApiProblem(error).title.trim()
  return {
    title: "Your change to the thank-you email wasn't saved",
    description: [
      why ? (/[.!?]$/.test(why) ? why : `${why}.`) : null,
      'Your words are kept in this browser. Open the meeting again to save them.',
    ]
      .filter(Boolean)
      .join(' '),
  }
}
