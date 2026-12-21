/**
 * A project's panel and its Edit (PLAN-V38 choice 16), and the panel's Actions and Meetings tabs
 * and its Previous and Next (PLAN-V40 choices 39, 41 and 42): the prototype's words with "AI" for
 * "Claude", and this plan's own where it has none. Every word is Al-khair's to change at the look.
 */
import type {
  StrategyAgreedChange,
  StrategyGroupKey,
  StrategyHistory,
} from '@/api/hooks/strategy-projects'
import { formatShortDate, humanise } from '@/lib/format'
import { BUSINESS_DEVELOPMENT, CLIENT_RELATIONS } from './words'

export const PANEL_LOADING = "Loading the project's panel."
export const PANEL_FAILED = "This project's panel couldn't be loaded right now."
export const PROJECT_GONE = 'This project is off the list.'
export const PROJECT_GONE_LINE = 'Someone took it off, or its deal closed in HubSpot.'
/** 404 `project_off_list` (K-REVIEW finding 13): the server's title and words, as it sends them. */
export const OFF_LIST_TITLE = 'Not on the list now'
export const PROJECT_OFF_LIST =
  "This project was taken off the key projects list, so its panel isn't open any more."
/** The way back from a panel with no project: it closes, and the page is as it was. TBC. */
export const GO_BACK = 'Go back'
export const NOT_IN_COPY = "Its deal isn't open in HubSpot's copy any more."

export const TALK_ABOUT_IT_FIRST = 'Talk about it first'
export const FACTS = "The project's facts"
export const VALUE = 'Value'
export const RATING = 'Rating'
export const STRATEGY_BY = 'Strategy by'
export const CONTRACT_BY = 'Contract by'
export const LOCATION = 'Location'
export const NOT_SET = 'Not set'

/** The four tabs (PLAN-V40 choice 41). */
export const PANEL_TABS = "The project's tabs"
export const STATUS = 'Status'
export const ACTIONS = 'Actions'
export const MEETINGS = 'Meetings'
export { WIN_PLAN } from '../kit/words'

/** "Actions 3": a tab with its count, as a screen reader says it. */
export function tabWithCount(name: string, count: number): string {
  return `${name} ${String(count)}`
}

/** Previous and Next (choice 42). */
export const STEP_THROUGH = 'Step through the projects'
export const PREVIOUS_PROJECT = 'Previous project'
export const NEXT_PROJECT = 'Next project'

/** "2 of 14": where the open project is on the list as it shows, filters included. */
export function placeWords(at: number, of: number): string {
  return `${String(at)} of ${String(of)}`
}

/** The Actions tab. */
export const ACTIONS_LOADING = "Loading the project's actions."
export const ACTIONS_FAILED = "This project's actions couldn't be loaded right now."
/** "No actions yet. They come from the meeting.", as a title and its line. */
export const NO_ACTIONS_TITLE = 'No actions yet.'
export const NO_ACTIONS_LINE = 'They come from the meeting.'
export const PROJECT_ACTIONS = "The project's actions"
export const EACH_IS_A_TASK =
  'Each one is a HubSpot task, so ticking it here also ticks it on Tasks.'
export const SHOW_ON_ACTIONS = 'Show these on Actions'

/** "2 to do · 1 late · 3 done": the project's actions at a glance. */
export function actionsSummary(open: number, late: number, done: number): string {
  return [`${String(open)} to do`, late > 0 ? `${String(late)} late` : null, `${String(done)} done`]
    .filter(Boolean)
    .join(' · ')
}

/** "The first 100 of 124. The rest are on Actions." */
export function firstActions(shown: number, total: number): string {
  return `The first ${String(shown)} of ${String(total)}. The rest are on Actions.`
}

/** The Meetings tab. */
export const MEETINGS_LOADING = "Loading the project's meetings."
export const MEETINGS_FAILED = "This project's meetings couldn't be loaded right now."
export const NO_MEETINGS_YET = 'No meeting has talked about this project yet.'
export const PROJECT_MEETINGS = "The project's meetings"
export const SHOW_ALL = 'Show all'
export const LOADING_THE_REST = 'Loading the rest…'
export const ON_NOW = 'On now'
export const WHAT_WAS_SAID = 'What was said'
export const ACTIONS_AGREED = 'Actions agreed'
export const CHANGES_AGREED = 'Changes agreed'
/** A meeting that only agreed things for it, with no note. */
export const NOTHING_SAID = 'No note was taken.'

/** "Show all 8": how many meetings there are in all. */
export function showAllWords(total: number): string {
  return `${SHOW_ALL} ${String(total)}`
}

/** "The newest 5 of 8 meetings." */
export function newestMeetings(shown: number, total: number): string {
  return `The newest ${String(shown)} of ${String(total)} meetings.`
}

/** An agreed action's second line: "Jo Sample · by 18 Dec", then "Done", "Late" or "Closed". */
export function agreedActionMeta(
  owner: string | null,
  dueOn: string,
  status: 'open' | 'done' | 'closed',
  late: boolean,
  today: string,
): string {
  const state = status === 'done' ? 'Done' : status === 'closed' ? 'Closed' : late ? 'Late' : null
  return [owner, `by ${formatShortDate(dueOn, today)}`, state].filter(Boolean).join(' · ')
}

/**
 * An agreed change in plain words, with its values as the meeting's card showed them: "Close date:
 * Wed 9 Dec 2026 to Fri 15 Jan 2027", "New date for "Send the proposal": Fri 18 Dec 2026", or
 * "Closed "Send the proposal"".
 */
export function agreedChangeWords(change: StrategyAgreedChange): string {
  const what = change.action_what ? `"${change.action_what}"` : 'an action'
  const to = change.to_value ?? NOT_SET.toLowerCase()
  if (change.kind === 'task_close') return `Closed ${what}`
  if (change.kind === 'task_due') return `New date for ${what}: ${to}`
  return `${change.field_label}: ${change.from_value ?? NOT_SET.toLowerCase()} to ${to}`
}

/** Where an agreed change is kept, after its words. */
export const AGREED_WHERE = { hubspot: 'In HubSpot', contour: 'In Contour HQ' } as const
export const STATUS_UPDATE = 'Status update'
export const NO_UPDATE_YET = 'No update yet.'
export const CHECK_DRAFT = "Check AI's draft in Status updates"
export const NEXT_ACTION = 'Next action'
export const NO_NEXT_ACTION = 'No next action yet.'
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

/** "Take it off the list: Northwind Traders", for a screen reader. */
export function takeOffLabel(company: string): string {
  return `${TAKE_OFF}: ${company}`
}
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
    // A card's save on Key projects (PLAN-V40 T6-7).
    case 'close_date':
      return `${CONTRACT_BY} changed from ${from ? formatShortDate(from) : NOT_SET.toLowerCase()} to ${to ? formatShortDate(to) : NOT_SET.toLowerCase()}`
    case 'next_action':
      return to ? `${NEXT_ACTION} is now “${to}”` : `${NEXT_ACTION} taken off`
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
