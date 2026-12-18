/**
 * The meeting screen's words (PLAN-V38 "Words on screen", Start meeting, and choices 23 to 25).
 * The plan's words come first, word for word; a line marked TBC is this screen's own, for
 * Al-khair's look (A2). The kit's words (`../kit/words.ts`) keep the frame's: "Key projects",
 * "Agenda", "So far" and "The menu is hidden so the list fills a shared screen."
 *
 * The screens say "AI", never "Claude". No em dash, sentence case, and no setting or file name
 * (`test/screen-words.test.ts` and `./words.test.ts` read them).
 */
import { pluralise } from '@/lib/format'

// --- No meeting running ------------------------------------------------------------------------

export const NO_MEETING_RUNNING = 'No meeting is running.'
/** For the chair: Start meeting is on this screen. TBC. */
export const NO_MEETING_START =
  'Start meeting puts the key projects on this screen, one project at a time.'
/** For anyone who can't start it. TBC. */
export const NO_MEETING_WAIT =
  'When the chair starts the meeting, the list fills this screen, one project at a time.'
export const START_MEETING = 'Start meeting'
export const STARTING = 'Starting the meeting.'
export const LOADING_MEETING = 'Loading the meeting.'
export const MEETING_NOT_LOADED = "The meeting couldn't be loaded."
export const NOT_STARTED = "The meeting didn't start."
export const NOTHING_DISCUSSED = 'Nothing discussed yet'
export const AGENDA_LATER = 'The agenda shows here once the meeting starts.'
export const SO_FAR_LATER = 'What the meeting discusses and agrees shows here.'

// --- A teammate with the Join tick alone ----------------------------------------------------------

/** The screen is the Run tick's: for a teammate, where they are, not a missing tick. TBC. */
export const CHAIR_ONLY = 'Only the person running the meeting opens this screen.'
/** Under it, with the way back. TBC. */
export const CHAIR_ONLY_LINE = "Key projects has the list, with each project's update."

// --- The top bar and the foot -------------------------------------------------------------------

export const END_MEETING = 'End meeting'
/** End waits for a move still on its way. TBC. */
export const SENDING_LAST = 'Sending the last changes first.'
export const THE_MINUTES = 'the minutes'
export const END_AND_CHECK = 'End meeting and check the minutes'
export const PREVIOUS = 'Previous'
export const NOTHING_TO_DISCUSS = 'Nothing to discuss'

/** "Next: Northwind". */
export function nextWords(name: string): string {
  return `Next: ${name}`
}

/** "2 of 19": a step's place, Last meeting's actions counted. */
export function placeWords(step: number, steps: number): string {
  return `${String(step + 1)} of ${String(steps)}`
}

/** Said to a screen reader as a step comes: "2 of 19: Northwind". */
export function arrivedWords(step: number, steps: number, name: string): string {
  return `${placeWords(step, steps)}: ${name}`
}

/** "22:14", or "1:02:14" after an hour: how long the meeting has run. */
export function clockWords(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const two = (value: number): string => String(value).padStart(2, '0')
  return hours > 0
    ? `${String(hours)}:${two(minutes)}:${two(rest)}`
    : `${String(minutes)}:${two(rest)}`
}

// --- Leaving, and ending ------------------------------------------------------------------------

export const LEAVE_TITLE = 'Leave the meeting screen?'
export const LEAVE_LINE = 'The meeting stays open. Open it again from Key projects to carry on.'
export const LEAVE = 'Leave'
export const STAY = 'Stay'
export const END_TITLE = 'End the meeting?'
export const END_LINE =
  'The minutes are written next. Nothing goes to HubSpot until you check them and send.'
export const KEEP_GOING = 'Keep going'

/** End waits while Talk listens: what it hears becomes a note once it stops. TBC. */
export const STOP_TALK_FIRST = 'Stop Talk first, so what it heard is saved as a note.'

/** End waits for notes still in this browser: ending first would lose them. TBC. */
export function waitToEndWords(notes: number): string {
  const them = notes === 1 ? 'it is' : 'they are'
  return `${pluralise(notes, 'note')} still to send. End the meeting once ${them} sent.`
}

// --- Last meeting's actions (step 0) ------------------------------------------------------------

export const LAST_ACTIONS = "Last meeting's actions"
export const LAST_ACTIONS_LINE =
  'Start with what was promised. The ticks come from HubSpot: a task closed there shows as done here.'
export const NO_LAST_NEXT = 'Press Next to start with the first project.'
export const ACTION_STATES = {
  done: 'Done',
  open: 'Open',
  late: 'Late',
  closed: 'Closed',
} as const

/** The agenda's line for step 0: "2 open", "All done", or "None". TBC. */
export function openWords(open: number, total: number): string {
  if (total === 0) return 'None'
  return open === 0 ? 'All done' : `${String(open)} open`
}

// --- One project --------------------------------------------------------------------------------

export const TALK_FIRST = 'Talk first'
export const VALUE = 'Value'
export const STRATEGY_BY = 'Strategy by'
export const RATING = 'Rating'
export const REP = 'Rep'
export const STATUS_UPDATE = 'Status update'
/** The update wasn't ready when the meeting started. TBC. */
export const NOT_READY = 'No new update for this meeting.'
export const NEXT_ACTION = 'Next action:'
/** Its open actions from earlier meetings. TBC. */
export const STILL_OPEN = 'Still open from earlier meetings'
/** The agenda's tick, for a screen reader. */
export const DISCUSSED = 'Discussed'

/** "4 of 5". */
export function ratingWords(rating: number): string {
  return `${String(rating)} of 5`
}

/** "due 5 Dec". */
export function dueOnWords(day: string): string {
  return `due ${day}`
}

// --- What did we agree? -------------------------------------------------------------------------

export const AGREE = 'What did we agree?'
export const AGREE_LINE =
  'Say it or type it the way you would in the room. AI turns it into actions and HubSpot changes for you to check.'
/** No mic: the voice tool is set to typing, or this person can't read it. TBC. */
export const AGREE_LINE_TYPED =
  'Type it the way you would in the room. AI turns it into actions and HubSpot changes for you to check.'
/** AI task 3 is off: a note is kept as it is (choice 25). TBC. */
export const AGREE_LINE_OFF = 'AI is off, so a note is kept as it is. Add the action by hand.'
export const TALK = 'Talk'
export const LISTENING = 'Listening… tap to stop'
export const WRITING_IT_OUT = 'Writing it out'
/** The model on the device gets ready before the mic opens (PLAN-V24 choice 25). */
export const GETTING_VOICE_READY = 'Getting voice to text ready'
export const OR = 'or'
export const TYPE_LABEL = 'Type what was agreed'
export const TYPE_HINT = 'For example: Jo sends the layout by Friday'
export const ADD = 'Add'
export const ADD_BOTH = 'Add both'
export const NOT_NOW = 'Not now'
export const UNDO = 'Undo'
export const OK = 'OK'
export const AI_HEARD = 'AI heard:'
export const ACTION = 'Action'
export const HUBSPOT_CHANGE = 'HubSpot change'
export const WHO_OWNS = 'Who owns this?'
export const WHO_DOES_IT = 'Who does it'
export const BY_WHEN = 'By when'
export const PICK_SOMEONE = 'Pick someone'
export const PICK_SOMEONE_LINE = 'Pick someone on the team.'
export const PICK_A_DAY = 'Pick a day from today on.'
export const SAY_WHAT = 'Say what is to be done.'
export const SAVED_HERE = "Saved here. It will send when you're back online."
export const SAVING_NOTE = 'Saving the note.'
export const THE_NOTE = 'the note'
export const NOTHING_HEARD = 'Nothing was heard. Talk again, or type it.'
/** AI read the note and found nothing to add. TBC. */
export const NOTHING_NEW = 'AI found no action or change in this note.'
export const BY_HAND = 'Add an action by hand'
export const WHAT = 'What'
export const ADD_ACTION = 'Add action'
export const REMOVE = 'Remove'
export const TAKE_BACK = 'Take back'
export const NOT_SET = 'Not set'
/** A change the field map keeps in Contour HQ, not HubSpot. TBC. */
export const KEPT_IN_CONTOUR = 'Kept in Contour HQ'
/** Talk stopped by itself after its longest turn. TBC. */
export const TALK_STOPPED = 'Talk stops after 2 minutes. What was said is saved as a note.'
/** The mic's code didn't download: the mic card's own words for a tool that didn't load. */
export const TOOL_DIDNT_LOAD =
  "The voice tool didn't load. Check your connection, then try again. You can type meanwhile."

/** "Add", "Add both" or "Add all 3": the note's actions and changes, together. */
export function addWords(count: number): string {
  if (count <= 1) return ADD
  if (count === 2) return ADD_BOTH
  return `Add all ${String(count)}`
}

/** "Agreed for Northwind". */
export function agreedForWords(name: string): string {
  return `Agreed for ${name}`
}

/** The words as said, in quotes. */
export function quoted(text: string): string {
  return `“${text.trim()}”`
}

/** After Not now, with Undo: 'Not added: “Jo sends the layout by Friday”'. TBC. */
export function notAddedWords(body: string): string {
  return `Not added: ${quoted(body)}`
}

/** An unsure name, as it was heard. TBC. */
export function heardNameWords(name: string): string {
  return `Heard “${name.trim()}”, but AI isn't sure who that is.`
}

/** A new action that replaces an open one. TBC. */
export function replacesWords(what: string): string {
  return `It replaces “${what.trim()}”, which closes when the minutes are sent.`
}

/** What AI heard that code threw out. TBC. */
export function leftOutWords(count: number): string {
  const things = count === 1 ? 'one thing' : `${String(count)} things`
  return `AI left out ${things}: a value that wasn't said, or a field it can't change.`
}

/** Said to a screen reader when AI has read a note. TBC. */
export function readyWords(count: number): string {
  return count === 0 ? NOTHING_NEW : `AI heard ${pluralise(count, 'thing')} to check.`
}

/** "Jo · Fri 19 Dec": an agreed action's owner and day. */
export function ownerDayWords(owner: string | null, day: string): string {
  return owner ? `${owner} · ${day}` : day
}

/** "Close date: 30 Jan 2027 → 27 Feb 2027". */
export function changeWords(label: string, from: string | null, to: string | null): string {
  return `${label}: ${from ?? NOT_SET} → ${to ?? NOT_SET}`
}

// --- So far -------------------------------------------------------------------------------------

export const PROJECTS_DISCUSSED = 'Projects discussed'
export const HUBSPOT_CHANGES = 'HubSpot changes'
export const THIS_QUARTER = 'This quarter'
export const NONE_YET = 'None yet.'
export const BD = 'BD'
export const CR = 'CR'

/** "4 of 18". */
export function ofWords(part: number, whole: number): string {
  return `${String(part)} of ${String(whole)}`
}

/** "4 of 18 discussed · 3 actions": the top bar's line, as the server words it. */
export function progressWords(discussed: number, projects: number, actions: number): string {
  return `${ofWords(discussed, projects)} discussed · ${pluralise(actions, 'action')}`
}

/** "And 2 more.": the actions agreed past the newest few that So far lists. TBC. */
export function moreWords(count: number): string {
  return `And ${String(count)} more.`
}

/** "Actions · 3". */
export function actionsWords(count: number): string {
  return `Actions · ${String(count)}`
}

/** "2 with nothing to discuss". */
export function nothingToDiscussWords(count: number): string {
  return `${String(count)} with nothing to discuss`
}

/** "was A$20.7M at the start". */
export function wasWords(amount: string): string {
  return `was ${amount} at the start`
}

// --- A project's own section: one talked about first keeps it -----------------------------------

export const SECTION_TITLES = {
  bd_now: 'BD this quarter',
  bd_next: 'BD next quarter',
  bd_focus: 'BD focus follow-up',
  cr_now: 'CR contract this quarter',
  cr_next: 'CR contract next quarter',
} as const
