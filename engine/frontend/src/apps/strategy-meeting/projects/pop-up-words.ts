/**
 * The list's pop-ups' words (PLAN-V38 choices 6, 8 and 9): Set up Key projects, Add to Key
 * projects and Meeting settings. The prototype's where it has them, else this plan's own. Every
 * word is Al-khair's to change at the look (A2).
 */
import { formatShortDate, formatTime, pluralise } from '@/lib/format'
import { centsToDecimal, formatMoney } from '@/lib/money'
import { dayWords } from '../kit/words'

export const CANCEL = 'Cancel'
export const CLOSE = 'Close'

/** Set up Key projects (choice 9). */
export const LOADING_SUGGESTED = 'Loading the suggested deals.'
export const SUGGESTED_FAILED = "The suggested deals couldn't be loaded right now."
export const SUGGESTED_LABEL = 'Suggested deals'
export const MORE_QUALIFY =
  'More deals qualify than this list shows. Add the rest one by one with Add to Key projects.'
export const PICK_ONE = 'Pick at least one deal.'

/**
 * The list in value bands (20 Dec 2026, Al-khair's ask, waiting for his look): the biggest band
 * open, the rest folded, each with how many deals, their value and how many are ticked.
 */
export function bandAbove(cents: number): string {
  return `${shortMoney(cents)} or more`
}

/** "A$5M to A$10M". */
export function bandBetween(fromCents: number, toCents: number): string {
  return `${shortMoney(fromCents)} to ${shortMoney(toCents)}`
}

/** "Under A$5M", when the list has no lower limit. */
export function bandUnder(cents: number): string {
  return `Under ${shortMoney(cents)}`
}

/** "4 deals · A$58M". */
export function bandFacts(count: number, cents: number): string {
  return `${pluralise(count, 'deal')} · ${shortMoney(cents)}`
}

/** "3 of 4 ticked". */
export function tickedOf(ticked: number, count: number): string {
  return `${String(ticked)} of ${String(count)} ticked`
}

/** The band's own box, for a screen reader: "Every deal of A$10M or more". */
export function everyDealOf(band: string): string {
  return `Every deal of ${band}`
}

/** Over the list: "26 of 28 deals ticked · A$142M". */
export function pickedSummary(ticked: number, count: number, cents: number): string {
  return `${String(ticked)} of ${pluralise(count, 'deal')} ticked · ${shortMoney(cents)}`
}

export const ADDING = 'Adding…'

/** "Open deals of A$2M or more, the biggest first. Untick any that shouldn't be on the list." */
export function setUpLine(minCents: number): string {
  return `Open deals of ${shortMoney(minCents)} or more, the biggest first. Untick any that shouldn't be on the list, and check each one's group.`
}

/** "No open deal of A$2M or more is waiting to go on the list." */
export function noSuggestions(minCents: number): string {
  return `No open deal of ${shortMoney(minCents)} or more is waiting to go on the list.`
}

/** "Add 3 to Key projects". */
export function addPicked(count: number): string {
  return `Add ${String(count)} to Key projects`
}

/** "Added 3 to Key projects." with what else happened. */
export function setUpDone(added: number, already: number, notFound: number): string {
  const parts = [`Added ${String(added)} to Key projects.`]
  if (already > 0) {
    parts.push(
      already === 1 ? '1 was on the list already.' : `${String(already)} were on the list already.`,
    )
  }
  if (notFound > 0) {
    parts.push(
      notFound === 1
        ? "1 isn't open in HubSpot any more."
        : `${String(notFound)} aren't open in HubSpot any more.`,
    )
  }
  return parts.join(' ')
}

/** "Taken off 3 Nov". */
export function takenOffOn(day: string, today: string): string {
  return `Taken off ${formatShortDate(day, today)}`
}

/** A deal's quiet line: "Proposal · Jo Sample · Contract by 31 Mar 2027". */
export function dealLine(
  stage: string | null,
  owner: string | null,
  closeOn: string | null,
  today: string,
): string {
  return [stage, owner, closeOn ? `Contract by ${formatShortDate(closeOn, today)}` : null]
    .filter(Boolean)
    .join(' · ')
}

export const GROUP_OF = 'Group'
export const BD_SHORT = 'BD'
export const CR_SHORT = 'CR'

/** Add to Key projects (choice 8). */
export const ADD_LINE =
  "Open deals that aren't on the list, the biggest first. Search by deal or company name."
export const SEARCH_DEALS = 'Search open deals'
export const SEARCH_DEALS_PLACEHOLDER = 'Deal or company name'
export const ADD = 'Add'
export const ADDED = 'Added'
export const ON_THE_LIST = 'On the list already'
export const DEALS_FAILED = "The open deals couldn't be loaded right now."
export const LOADING_DEALS = 'Loading open deals.'
export const NO_DEALS =
  'No open deal matches. If it is new in HubSpot, sync with HubSpot, then search again.'

/** "Northwind Traders is on Key projects." Its message has Undo (PLAN-V40 choice 38). */
export function addedWords(company: string): string {
  return `${company} is on Key projects.`
}

export const UNDO = 'Undo'

/** The row's Undo, for a screen reader: "Undo: take Northwind Traders off the list again". */
export function undoAddLabel(company: string): string {
  return `Undo: take ${company} off the list again`
}

/** Meeting settings (choice 6). */
export const SETTINGS_LINE = 'Only the person who runs the meeting sees these.'
export const LOADING_SETTINGS = "Loading the meeting's settings."
export const SETTINGS_FAILED = "The meeting's settings couldn't be loaded right now."
export const DAY = 'Day'
export const TIME = 'Time'
export const TIME_HELP = "Melbourne's time, as every time in Contour HQ."
export const HOW_OFTEN = 'How often'
export const WEEKLY = 'Every week'
export const EVERY_TWO_WEEKS = 'Every two weeks'
export const FIRST_MEETING = 'Next meeting'
export const FIRST_MEETING_HELP = 'The two weeks count from this meeting.'
export const REMIND = 'Remind everyone the day before'
export const REMIND_HELP =
  '"Update your key projects" shows on each person\'s Today, with AI\'s drafts ready.'
export const MINUTES_TO = 'Who also gets the minutes'
export const MINUTES_TO_HELP =
  'They get the minutes by email too. Only people with a Contour address can be picked.'
export const NOBODY_ELSE = 'Nobody else yet.'
export const ADD_PERSON = 'Add a person'
export const PICK_PERSON = 'Pick a person'
export const NO_ONE_TO_ADD = 'Everyone who can get the minutes is picked.'
export const SAVE_SETTINGS = 'Save settings'
export const SAVING_SETTINGS = 'Saving…'
export const SETTINGS_SAVED = 'Meeting settings saved'
export const READ_ONLY_SETTINGS = 'Only someone with the Run tick changes these.'

/** "Take Kim Sample off the minutes". */
export function removePerson(name: string): string {
  return `Take ${name} off the minutes`
}

/** "The next meeting is Tue 22 Dec, 9:00 am." */
export function nextMeetingWords(meetingOn: string, meetingAt: string, today: string): string {
  return `The next meeting is ${dayWords(meetingOn, today)}, ${formatTime(meetingAt)}.`
}

export const DAYS = [
  { value: 'monday', label: 'Monday' },
  { value: 'tuesday', label: 'Tuesday' },
  { value: 'wednesday', label: 'Wednesday' },
  { value: 'thursday', label: 'Thursday' },
  { value: 'friday', label: 'Friday' },
] as const

/** "9:00 am" from "09:00". */
export function clockWords(clock: string): string {
  const [hours, minutes] = clock.split(':').map(Number)
  if (hours === undefined || minutes === undefined || Number.isNaN(hours)) return clock
  const half = hours < 12 ? 'am' : 'pm'
  const twelve = hours % 12 === 0 ? 12 : hours % 12
  return `${String(twelve)}:${String(minutes).padStart(2, '0')} ${half}`
}

/** The times to pick: every half hour from 7:00 am to 6:00 pm, and the one saved. */
export function clockChoices(saved: string): string[] {
  const all: string[] = []
  for (let minutes = 7 * 60; minutes <= 18 * 60; minutes += 30) {
    all.push(
      `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
    )
  }
  if (!all.includes(saved)) all.push(saved)
  return all.sort()
}

/** A count of people: "2 people". */
export function peopleWords(count: number): string {
  return pluralise(count, 'person', 'people')
}

function shortMoney(cents: number): string {
  return formatMoney(centsToDecimal(cents), { currency: 'AUD', compact: true, decimals: 0 })
}
