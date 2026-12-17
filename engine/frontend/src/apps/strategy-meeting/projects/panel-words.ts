/**
 * A project's panel and its Edit (PLAN-V38 choice 16): the prototype's words with "AI" for
 * "Claude", and this plan's own where it has none. Every word is Al-khair's to change at the look.
 */
import type {
  StrategyChange,
  StrategyGroupKey,
  StrategyHistory,
  StrategySectionKey,
} from '@/api/hooks/strategy-projects'
import { formatShortDate, humanise } from '@/lib/format'
import { formatMoney } from '@/lib/money'
import { centsToDecimal } from './model'
import { BUSINESS_DEVELOPMENT, CLIENT_RELATIONS } from './words'

export const PANEL_LOADING = "Loading the project's panel."
export const PANEL_FAILED = "This project's panel couldn't be loaded right now."
export const PROJECT_GONE = 'This project is off the list.'
export const PROJECT_GONE_LINE = 'Someone took it off, or its deal closed in HubSpot.'
export const NOT_IN_COPY = "Its deal isn't open in HubSpot's copy any more."

export const TALK_ABOUT_IT_FIRST = 'Talk about it first'
export const FACTS = "The project's facts"
export const VALUE = 'Value'
export const RATING = 'Rating'
export const STRATEGY_BY = 'Strategy by'
export const CONTRACT_BY = 'Contract by'
export const LOCATION = 'Location'
export const NOT_SET = 'Not set'

export const STATUS = 'Status'
export { WIN_PLAN } from '../kit/words'
export const STATUS_UPDATE = 'Status update'
export const NO_UPDATE_YET = 'No update yet.'
export const CHECK_DRAFT = "Check AI's draft in Status updates"
export const NEXT_ACTION = 'Next action'
export const NO_NEXT_ACTION = 'No next action yet.'
export const SINCE_LAST_MEETING = 'Since the last meeting'
export const ABOUT = 'About the project'
export const NO_DESCRIPTION = 'No description in HubSpot.'
export const WHERE_FROM = 'Where each fact is from'
export const HISTORY = 'History'

/** The Win plan tab (T6-1): its parts, and its words when there is none. TBC: this panel's own. */
export const HOW_WE_WIN = 'How we win it'
export const NO_WIN_PLAN = 'No win plan yet.'
/** None for this project: Research isn't part of this Contour HQ. TBC. */
export const NO_RESEARCH_HERE =
  "A win plan is written from the company's Research report, and Research isn't part of Contour HQ here."
/** Under the server's "No Research report yet.": what a win plan needs. TBC. */
export const NO_REPORT_LINE =
  "A win plan is written from the company's Research report, its calls and its news."
export const TRY_AGAIN = 'Try again'

/** The handover note (T6-2), in the Win plan tab of a project in Client relations. */
export const HANDOVER_NOTE = 'Handover note'
/** What AI writes, after the verb: "Writing the handover note". */
export const THE_HANDOVER_NOTE = 'the handover note'
export const HANDOVER_PARTS = {
  who: "Who's who",
  promised: 'What we promised',
  watch: 'Watch out for',
} as const
/** A part with nothing in it. TBC. */
export const NOTHING_NOTED = 'Nothing noted.'
export const EDIT_HANDOVER = 'Edit the handover note'
export const HANDOVER_SAVED = 'Handover note saved.'
/** The server's own words for an empty note. */
export const WRITE_SOMETHING = 'Write something in at least one part.'
/** Someone else saved it while the person was editing: the person's words stay. TBC. */
export const HANDOVER_CHANGED_LINE =
  'Someone else saved the handover note while you were editing. Your words are still here: Save keeps yours, Cancel shows theirs.'

export const OPEN_DEAL_PAGE = 'Open the deal page'
export const OPEN_IN_HUBSPOT = 'Open in HubSpot'
export const NEW_TAB = '(opens in a new tab)'

/** Edit (choice 8). */
export const EDIT = 'Edit'
export const EDIT_LABEL = 'Edit the group, Focus follow-up and rating'
export const GROUP = 'Group'
export const FOCUS_FOLLOW_UP = 'Focus follow-up'
export const FOCUS_HELP = 'It sits in Focus follow-up projects, whatever its date.'
export const RATING_HELP = 'How likely we are to win it, from 1 to 5.'
export const KEPT_IN_HUBSPOT = 'Kept in HubSpot: change it there.'
export const SAVE = 'Save'
export const SAVING = 'Saving…'
export const CANCEL = 'Cancel'
export const NOTHING_CHANGED = 'Nothing changed.'
export const TAKE_OFF = 'Take it off the list'
export const TAKING_OFF = 'Taking it off…'
export const UNDO = 'Undo'
export const CHANGED_TITLE = 'Changed by someone else'
export const CHANGED_LINE =
  "The panel shows their change now. Make yours again if it's still needed."

/** "Northwind Traders saved." */
export function savedWords(company: string): string {
  return `${company} saved.`
}

/** "Northwind Traders is off the list." */
export function takenOffWords(company: string): string {
  return `${company} is off the list.`
}

/** "Northwind Traders is back on the list." */
export function backWords(company: string): string {
  return `${company} is back on the list.`
}

export const GROUP_NAMES: Record<StrategyGroupKey, string> = {
  bd: BUSINESS_DEVELOPMENT,
  cr: CLIENT_RELATIONS,
}

/** "4 of 5", or "Not set". */
export function ratingWords(rating: number | null): string {
  return rating === null ? NOT_SET : `${String(rating)} of 5`
}

/** "BD rep: Jo Sample · CR rep: not yet". */
export function repsWords(bd: string | null, cr: string | null): string {
  return `BD rep: ${bd ?? 'not yet'} · CR rep: ${cr ?? 'not yet'}`
}

/** "Updated 10 Dec". */
export function updatedOn(day: string, today: string): string {
  return `Updated ${formatShortDate(day, today)}`
}

/** "No changes since 15 Dec". */
export function noChangesSince(sinceOn: string, today: string): string {
  return `No changes since ${formatShortDate(sinceOn, today)}`
}

function money(cents: number | null): string {
  return cents === null
    ? NOT_SET
    : formatMoney(centsToDecimal(cents), { currency: 'AUD', compact: true, decimals: 0 })
}

function day(value: string | null, today: string): string {
  return value ? formatShortDate(value, today) : NOT_SET
}

/** One change since the last meeting, in a line: "Value went from A$1.1M to A$1.5M". */
export function changeWords(
  change: StrategyChange,
  sinceOn: string | null,
  sections: Partial<Record<StrategySectionKey, string>>,
  today: string,
): string {
  switch (change.kind) {
    case 'new':
      return sinceOn
        ? `New on the list since ${formatShortDate(sinceOn, today)}`
        : 'New on the list'
    case 'value':
      return `Value went from ${money(change.from_cents)} to ${money(change.to_cents)}`
    case 'strategy_on':
      return `Strategy date moved from ${day(change.from_on, today)} to ${day(change.to_on, today)}`
    case 'close_on':
      return `Contract by moved from ${day(change.from_on, today)} to ${day(change.to_on, today)}`
    case 'section': {
      const from = change.from_section ? (sections[change.from_section] ?? null) : null
      const to = change.to_section ? (sections[change.to_section] ?? null) : null
      return from && to ? `Moved from ${from} to ${to}` : 'Moved to another section'
    }
  }
}

const VIA: Record<string, string> = {
  hubspot: 'HubSpot',
  list_check: 'The monthly check',
  meeting: 'The meeting',
  update: 'A status update',
  set_up: 'Set up',
}

/** One line of a project's history: what changed. */
export function historyWords(entry: StrategyHistory): string {
  const from = entry.from_value
  const to = entry.to_value
  switch (entry.field) {
    case 'added':
      return entry.via === 'set_up' ? 'Added with Set up Key projects' : 'Added to the list'
    case 'taken_off':
      return 'Taken off the list'
    case 'group':
      return to === 'bd' || to === 'cr' ? `Moved to ${GROUP_NAMES[to]}` : 'Moved to the other group'
    case 'focus':
      return to === 'true' ? 'Marked Focus follow-up' : 'No longer Focus follow-up'
    case 'rating':
      return `Rating changed from ${from ?? NOT_SET.toLowerCase()} to ${to ?? NOT_SET.toLowerCase()}`
    case 'strategy_on':
      return `Strategy date changed from ${from ? formatShortDate(from) : NOT_SET.toLowerCase()} to ${to ? formatShortDate(to) : NOT_SET.toLowerCase()}`
    case 'cr_rep':
      return to ? `CR rep is now ${to}` : 'CR rep taken off'
    case 'talk_first':
      return 'Put first for the next meeting'
    default:
      return humanise(entry.field)
  }
}

/** Who made it and when: "Sam Sample · 16 Dec", or "HubSpot · 16 Dec". */
export function historyMeta(entry: StrategyHistory, today: string): string {
  const who = entry.by?.name ?? VIA[entry.via] ?? null
  const when = formatShortDate(entry.at, today)
  return who ? `${who} · ${when}` : when
}
