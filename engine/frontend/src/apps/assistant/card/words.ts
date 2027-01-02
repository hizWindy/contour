/**
 * The review card's words (PLAN-V22 T3-3 and T3-4, choices 19 to 24, "Words for when things go
 * wrong"): plain, sentence case, no em dash, and no setting or file name (the screen-words test
 * reads them). The plan's own sentences are kept word for word. Every other line here is new, so
 * it is TBC until Al-khair's look.
 */
import { NEEDS_COMPANY_TITLE } from '@/apps/companies/call-logs/words'
import { ADD_TASK } from '../words'

// --- The card -------------------------------------------------------------------------------------

export const SEND = 'Send'
/**
 * The card's main button, by what it does. A task is added, never sent: a card made from an email
 * has the email's words in it, and "Send" looked as if the client would get them (PLAN-V41 T2-11).
 */
export const MAIN_BUTTON = { log_call: SEND, task: ADD_TASK, email: SEND } as const
export const CANCEL = 'Cancel'
/**
 * A call card's Cancel (PLAN-V23 T4-2): the call stays in Call logs' To confirm, to be sent with
 * the others in one go (Levi, 9 Nov: confirm after about 10 calls).
 */
export const LATER = 'Later'
export const SPEAK = 'Speak'
export const LEAVE_BOX = 'Leave the box'
/** Enter in the company's search box looks for the name typed (the PLAN-V24 browser check, TBC). */
export const FIND = 'Find'
export const REMOVE = 'Remove'
export const ADD = 'Add'

/** The hint bar's keys (choice 20). */
export const KEYS_NAME = 'Keys'

// --- The parts ------------------------------------------------------------------------------------

export const COMPANY = 'Company'
export const WHO = 'Who'
export const MEETING = 'Meeting'
/** Which deal to open (PLAN-V29 T5-6). */
export const DEAL = 'Deal'
export const NO_ONE = 'No one in particular'
export const HOW_IT_WENT = 'How it went'
export const THE_NOTE = 'The note'
export const WHAT = 'What to do'
export const WHEN = 'When'
export const FOR_WHOM = 'For whom'
export const FOR_YOU = 'You'
export const KIND = 'Kind'
export const MORE = 'More words'
export const TO = 'To'
export const SUBJECT = 'Subject'
export const BODY = 'The email'
export const ADD_SOMEONE = 'Add someone'
export const ADD_PLACEHOLDER = 'A name, or a Contour address'
export const NOTHING_ADDED = "No one matches that. Type a teammate's name or a Contour address."
export const WHEN_UNREADABLE = "That day can't be read. Try tomorrow, next tue or 24 nov."
export const WHEN_PAST = 'That day has gone. Pick today or a later day.'

/** The day a "When" box reads as, under it. */
export function dueLine(day: string): string {
  return `Due ${day}`
}

/** "Which James?" (the plan's table), or "Which company?" with no name heard. */
export function whichWords(heard: string, fallback: string): string {
  const name = heard.trim()
  return name ? `Which ${name}?` : fallback
}

export const WHICH_COMPANY = 'Which company?'
export const WHICH_PERSON = 'Which person?'
export const WHICH_TEAMMATE = 'Which teammate?'
export const WHICH_MEETING = 'Which meeting?'
export const WHICH_DEAL = 'Which deal?'

// --- The suggestion part (PLAN-V25 T1-2 and T2-2, choices 4 to 7 and 11; TBC at Al-khair's look) ---

/**
 * The card's one best guess, with its reason, as the server says it in `unsure` (the plan's "Words
 * on screen"): "Sample Logistics Pty Ltd? You meet them at 2 pm." The part shows the same words, so
 * the server's paragraph leaves them out (`lines.ts`).
 */
export function likelyWords(name: string, reason: string | null | undefined): string {
  const why = reason?.trim()
  return why ? `${name}? ${why}` : `${name}?`
}

/** A person found before their company: "Jo Sample at Northwind Sample Pty Ltd?" (T2-2). */
export function personAtWords(name: string, company: string | null | undefined): string {
  const where = company?.trim()
  return where ? `${name} at ${where}` : name
}

/** A person named with no company, found nowhere (the plan's words, as the server says them). */
export function personNowhereWords(heard: string): string {
  return `There's no '${heard.trim()}' in HubSpot. Say the company, or pick the person.`
}

/** Take the suggestion (Enter, "yes" or a tap). */
export const USE_IT = 'Use it'
/** Turn the suggestion down: the other choices and Search show. */
export const NOT_THIS_ONE = 'Not this one'
/** Find another than the choices shown. */
export const SEARCH = 'Search'
/** A sure pick, used at once: pick another, or take it back (DESIGN.md "Act at once, undo after"). */
export const CHANGE = 'Change'
export const UNDO_PICK = 'Undo'
/** The search box when a person was named: it finds people and companies (choice 11). */
export const FIND_PERSON_OR_COMPANY = 'Find the person or company'
/** The voice bar's pill beside a card with a suggestion (TBC). */
export const SAY_YES = "Say 'yes' to use it, or say the name."
/** Why a change of a saved call's company couldn't be made (the old call stays as it was). */
export const NOT_CHANGED_COMPANY = "The company couldn't be changed. Try again."

// --- Fill the gaps (PLAN-V25 Part 3, the plan's "Words on screen"; TBC at Al-khair's look) -------

const WEEKDAY = new Intl.DateTimeFormat('en-AU', { weekday: 'long', timeZone: 'UTC' })

/** "Monday", for a calendar day (YYYY-MM-DD). */
export function weekdayOf(date: string): string {
  return WEEKDAY.format(new Date(`${date}T12:00:00Z`))
}

/** A task's day not said, suggested: "Due Monday?". */
export function dueAskWords(date: string): string {
  return `Due ${weekdayOf(date)}?`
}
export const IN_A_WEEK = 'In a week'
export const PICK_A_DAY = 'Pick a day'

/** A task with no subject said: Use it keeps the suggestion, Type it puts the focus in the box. */
export const TYPE_IT = 'Type it'

/** The subject a follow-up gets when none was said: "Follow up with Jo Sample". */
export function followUpWithWords(name: string): string {
  return `Follow up with ${name}`
}

/** A Connected call with no follow-up (choice 14): "No follow-up yet. Add one for Friday?". */
export function nudgeWords(date: string): string {
  return `No follow-up yet. Add one for ${weekdayOf(date)}?`
}
export const ADD_IT = 'Add it'
export const NO = 'No'

/** The quick log's toast (choice 15): "Logging No answer with Jo Sample, Northwind.". */
export function quickLogWords(outcome: string, person: string, company: string): string {
  return `Logging ${outcome} with ${person}, ${company}.`
}

// --- What can go wrong (the plan's table, word for word) ----------------------------------------

/** No company found: the search list follows. */
export function noCompanyWords(heard: string): string {
  const name = heard.trim()
  return name ? `We couldn't find '${name}' in HubSpot. Pick the company.` : 'Pick the company.'
}

// --- When a name goes wrong (PLAN-V23 T1-6, the plan's table, word for word) ---------------------

/** HubSpot's own search found the company, and it is in our copy now. */
export function newInHubspotWords(name: string): string {
  return `${name} is new in HubSpot. We'll use it.`
}

/** Neither our copy nor HubSpot has it: the card offers to add it, and the search list. */
export function isntInHubspotWords(name: string): string {
  return `${name} isn't in HubSpot. Add it, or pick another company.`
}

/** HubSpot has a company with a close name. */
export function likeItWords(other: string, name: string): string {
  return `HubSpot already has ${other}. Use it, or add ${name} anyway.`
}

export const ADDING_OFF = "Adding companies to HubSpot is off for now. Pick a company that's there."

export const ADD_TO_HUBSPOT = 'Add to HubSpot'
export const ADD_ANYWAY = 'Add anyway'
/** While the add is on its way. */
export const ADDING = 'Adding.'
/** The check with HubSpot didn't answer: ask it again. */
export const TRY_AGAIN = 'Try again'

/** "Use Northwind Pty Ltd": take the company HubSpot already has. */
export function pickWords(name: string): string {
  return `Use ${name}`
}

/** The add's own boxes (TBC at Al-khair's look). */
export const COMPANY_NAME = 'Company name'
export const CITY = 'City'
export const CITY_HINT = 'Optional, like Perth'
export const CHECKING_HUBSPOT = 'Checking HubSpot.'
/** The check found no company with a close name: adding it is safe (TBC). */
export const NOTHING_LIKE_IT = 'HubSpot has no company like it.'
/** Back from the add to the search list. */
export const BACK = 'Back'
/** Under the company once the rep added it (TBC). */
export const ADDED_TO_HUBSPOT = 'Added to HubSpot.'

/** No meeting ahead, for a pre-read. */
export function noMeetingWords(company: string): string {
  return `${company} has no meeting in HubSpot in the next 60 days. Start a pre-read and type the date.`
}
export const NEW_PRE_READ = 'New pre-read'

export const HUBSPOT_OFF =
  'Sending to HubSpot is off for now, so the call waits in Call logs. Nothing is lost.'
export const OPEN_CALL_LOGS = 'Open Call logs'

/** The AI is off (the plan's table): Log call opens with the words. */
export const AI_OFF =
  "The Assistant can't read commands yet, so your words are in a new call note. Pick the company, then save."

// --- V on the card --------------------------------------------------------------------------------

export const LISTENING = 'Listening'
export const WORKING = 'Working it out'
export const TYPE_CHANGE = 'Type a change'
/** A change by voice that isn't one the card can make (TBC). */
export const CARD_CAN =
  'On this card you can change a box, send or cancel. Try saying it as one of those.'

// --- In a long conversation (PLAN-V24 T2-3 and T2-4; TBC at Al-khair's look) ------------------------

/** A new command said while a card is open (choice 13, the plan's words). */
export const SEND_OR_KEEP = 'Send or keep this one first.'

/** After a send, as the bar comes back (choice 13, the plan's word). */
export const SENT = 'Sent.'

/** A person or a teammate said by name, and no one there has it (the plan's words). */
export function noOneHereWords(words: string): string {
  return `There's no '${words}' here. Pick one, or say its number.`
}

/** Two or more fit what was said: the card asks again (TBC). */
export const PICK_ONE = 'Pick one, or say its number.'

// --- No call lost (PLAN-V24 T3-2, choices 17 to 19; TBC at Al-khair's look) ------------------------

/** A call whose company isn't found, saved at once as "Needs a company" (the plan's words). */
export function callSavedWords(heard: string): string {
  return `We couldn't find '${heard.trim()}'. The call is saved. Say the company again, or pick it.`
}

/**
 * The company said again, and found nowhere still (the plan's words). A task isn't in Call logs,
 * so its line stops at "pick it" (TBC).
 */
export function stillNoWords(words: string, inCallLogs: boolean): string {
  return inCallLogs
    ? `Still no '${words}'. Say it again, or pick it later in Call logs.`
    : `Still no '${words}'. Say it again, or pick it.`
}

// A send that holds a call that needs a company says Call logs' own words for it, from one place:
// "1 call needs a company first. It stays in Call logs." (`needsCompanySendWords`, T3-3).

/** Later on a call that still needs its company, under Call logs' group of that name (TBC). */
export const KEPT_NEEDS_COMPANY = `Kept in Call logs, under ${NEEDS_COMPANY_TITLE}.`

/**
 * A change said to a call that isn't sorted yet: it is made once the call is, even if the card has
 * closed by then (`held.ts`). Said once, as the change is kept (TBC).
 */
export const CHANGE_WAITS = 'That change will be made once the call is sorted.'

// --- Sending (T3-4) ---------------------------------------------------------------------------------

/**
 * In the voice bar's pill beside a card, while the conversation's mic is on (PLAN-V24 T5-1): what
 * to say to the card.
 */
export const SAY_SEND_IT = "Say 'send it' or press Enter"
/** The same in touch mode, as the card's strip says it: its main button is the one to tap (TBC). */
export function saySendItTouch(button: string = SEND): string {
  return `Say 'send it' or tap ${button}`
}

/**
 * The card's strip while it listens with its own mic (PLAN-V33 choice 13): no countdown, since it
 * listens until it closes. A screen reader hears it once, with the read-back.
 */
export const LISTENING_SEND_IT = "Listening. Say 'send it', or press Enter."
/**
 * The same in touch mode (a phone, or a screen tapped with a finger), where the card hides its key
 * hints: its main button by its own name (from PLAN-V33 T2-6's check; TBC).
 */
export function listeningTouch(button: string = SEND): string {
  return `Listening. Say 'send it', or tap ${button}.`
}

/**
 * "Send it" or "cancel" said in a conversation while the rep types in one of the card's boxes
 * (PLAN-V33 choice 13, from T2-6's check; TBC): nothing goes or closes, and the card says why.
 */
export const TYPING_HOLDS = "You're typing in a box. Leave it, then say it again."

/**
 * In the voice bar's pill beside a card that waits on its company (PLAN-V24 T5-1, from T3-2's
 * note), in place of "send it": the words said next fill its company search. The card itself says
 * to pick it, so this says the voice's part only (TBC).
 */
export const SAY_COMPANY = "Say the company's name."

/** The hold's toast: what goes in 5 seconds, by action. */
export const HOLD_TITLES = {
  log_call: 'Sending the call to HubSpot',
  task: 'Adding the task in HubSpot',
  email: 'Sending the email',
} as const

/** The hold's line under its title, with the seconds left. */
export function holdWords(seconds: number): string {
  return seconds === 1 ? 'In 1 second.' : `In ${seconds} seconds.`
}

export const UNDO = 'Undo'

/** After the send. */
export const CALL_SENT = 'The call is on its way to HubSpot.'
export const TASK_ADDED = 'Task added in HubSpot.'
export function emailSent(people: number): string {
  return people === 1 ? 'Email sent to 1 person.' : `Email sent to ${people} people.`
}
export const NOT_SENT = 'Not sent'
export const KEPT = 'Your draft is kept. Try again.'
export const OPEN = 'Open'

/** Later on a call (PLAN-V23 T4-2, the plan's words), with Open Call logs. */
export const CALL_KEPT = 'Kept in Call logs, to send with the others.'
/** Cancel: the draft stays (choice 19). */
export const DRAFT_KEPT = 'Not sent. Your draft is kept in this browser.'

/** A draft the last page closed on before it went (choice 22). */
export function draftsLeftWords(count: number): string {
  return count === 1
    ? "A draft from the Assistant wasn't sent."
    : `${count} drafts from the Assistant weren't sent.`
}
