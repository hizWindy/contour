/**
 * Minutes' words (PLAN-V38 T4-5 and T4-6, "Words on screen", and the prototype's Minutes frame),
 * in one place. The server says its own: what was sent ("Sent: 6 tasks, ..."), each part's
 * problem, "Sent to 7 people at 10:02 am" and every refusal. Every word is Al-khair's to change at
 * the look (A2).
 */
import { formatNumber, pluralise } from '@/lib/format'

export const PAGE_LINE =
  'The record of every strategy meeting: who came, what changed and what was agreed.'
export const LOADING = 'Loading the minutes.'
export const LOAD_FAILED = "The minutes couldn't be loaded right now."
export const NO_MEETING = 'No meeting yet'
export const NO_MEETING_LINE =
  'Minutes show here once the first strategy meeting ends: what was agreed, and what goes out.'
export const ON_NOW = 'The meeting is on now'
export const ON_NOW_LINE = 'Its minutes are ready here when it ends.'
export const GO_TO_MEETING = 'Go to the meeting'
export const SEE_ACTIONS = 'See all actions'

// --- The tiles -----------------------------------------------------------------------------------

export const LATEST_MEETING = 'Latest meeting'
export const READY_TO_SEND = 'Ready to send'
export const PROJECTS_DISCUSSED = 'Projects discussed'
export const BD_THIS_QUARTER = 'BD this quarter'
export const ALL_SENT = 'All sent'
export const HUBSPOT_UPDATED = 'HubSpot updated'
export const SUMMARY_SENT = 'Summary sent'
export const SUMMARY_NOT_SENT = "The summary isn't sent yet."
export const NOTHING_TO_SEND_YET = 'Nothing to send yet.'
export const EVERY_PROJECT = 'Every project came up.'

export const UNDER_A_MINUTE = 'Under a minute'

/**
 * "52 minutes · 6 came". The server counts whole minutes (`minutes_long`, rounded down), so a
 * meeting of 37 seconds is 0: "Under a minute · 6 came".
 */
export function lengthWords(minutes: number, came: number): string {
  const long = minutes < 1 ? UNDER_A_MINUTE : pluralise(minutes, 'minute')
  return `${long} · ${formatNumber(came)} came`
}

/** "14 of 18". */
export function ofWords(part: number, whole: number): string {
  return `${formatNumber(part)} of ${formatNumber(whole)}`
}

/**
 * "6 tasks and 3 changes" (the prototype's "6 tasks · 3 changes"). A tile is narrow on a laptop, so
 * the figure often takes two lines: each count keeps its number with its word, and the line breaks
 * at "and", never after a lone "·".
 */
export function readyFigure(tasks: number, changes: number): string {
  const keep = (words: string): string => words.replace(' ', '\u00a0')
  return `${keep(pluralise(tasks, 'task'))} and ${keep(pluralise(changes, 'change'))}`
}

/** "14 deal notes and 7 emails. Not sent yet." */
export function readyLine(notes: number, emails: number): string {
  return `${pluralise(notes, 'deal note')} and ${pluralise(emails, 'email')}. Not sent yet.`
}

/** "Still to send to HubSpot: 6 tasks, 3 changes and 14 notes." */
export function stillToHubSpot(tasks: number, changes: number, notes: number): string {
  return `Still to send to HubSpot: ${joinAnd([
    pluralise(tasks, 'task'),
    pluralise(changes, 'change'),
    pluralise(notes, 'note'),
  ])}.`
}

/** "2 to send". */
export function leftFigure(left: number): string {
  return `${formatNumber(left)} to send`
}

/** "2 didn't go. Try again sends only those." */
export function failedLine(failed: number): string {
  return `${formatNumber(failed)} didn't go. Try again sends only those.`
}

/** "Not discussed: Saltbush, Meridian, Tidewater and 2 more." Four names at most. */
export function notDiscussedWords(names: readonly string[]): string {
  if (names.length === 0) return EVERY_PROJECT
  const shown = names.slice(0, names.length > 4 ? 3 : 4)
  const more = names.length - shown.length
  return `Not discussed: ${joinAnd(more > 0 ? [...shown, `${formatNumber(more)} more`] : shown)}.`
}

/** "Up A$1M in the meeting." from the change, already in words. */
export function bdChangeWords(direction: 'up' | 'down', amount: string): string {
  return `${direction === 'up' ? 'Up' : 'Down'} ${amount} in the meeting.`
}
export const BD_SAME = 'No change in the meeting.'

// --- The tabs ------------------------------------------------------------------------------------

export const WHICH_MEETING = 'Which meeting'
export const EARLIER_MEETINGS = 'Earlier meetings'
export const LATEST = 'Latest'
export const JUST_ENDED = 'Latest · just ended'
export const LATEST_ON_NOW = 'Latest · on now'

// --- What goes out -------------------------------------------------------------------------------

export const WHAT_GOES_OUT = 'What goes out'
export const UNTICK_LINE = "Untick anything that's wrong. Nothing goes out until you press Send."
export const READER_LINE = 'Someone who runs the meeting sends these.'
export const SHOW = 'Show'
export const HIDE = 'Hide'
export const SENT = 'Sent'
export const DIDNT_GO = "Didn't go"
export const TRY_AGAIN = 'Try again'
export const NO_OWNER = 'No owner'
export const NOT_SET = 'Not set'
export const CAME = 'Came'
export const DIDNT_COME = "Didn't come"
export const NOTHING_IN_GROUP = 'Nothing here this time.'

export const GROUP_TITLES = {
  tasks: 'Tasks in HubSpot',
  changes: 'Changes to deals and tasks',
  notes: 'A note on each deal discussed',
  emails: 'An email to each person',
} as const

/** The group's one tick, for a screen reader: "Send all the tasks". */
export const GROUP_TICKS = {
  tasks: 'Send all the tasks',
  changes: 'Send all the changes',
  notes: 'Add all the deal notes',
  emails: 'Send all the emails',
} as const

/** "Show the 6 tasks", "Hide the 1 change": one and many read right. */
export function showWords(
  open: boolean,
  count: number,
  [one, many]: readonly [one: string, many: string],
): string {
  return `${open ? HIDE : SHOW} the ${pluralise(count, one, many)}`
}

export const GROUP_THINGS = {
  tasks: ['task', 'tasks'],
  changes: ['change', 'changes'],
  notes: ['note', 'notes'],
  emails: ['email', 'emails'],
} as const

/** The group's line: "6 of 6 · one per action, on each owner's Tasks page". */
export function groupLine(
  group: keyof typeof GROUP_TITLES,
  ticked: number,
  open: number,
  names: readonly string[],
): string {
  const count = ofWords(ticked, open)
  switch (group) {
    case 'tasks':
      return `${count} · one per action, on each owner's Tasks page`
    case 'changes':
      return names.length > 0 ? `${count} · ${joinAnd(names)}` : count
    case 'notes':
      return `${count} deals · each note holds only that deal's lines`
    case 'emails':
      return `${count} people · their own actions first, then the summary`
  }
}

/** "6 tasks sent", for a group with nothing left to send. */
export function groupSentWords(group: keyof typeof GROUP_TITLES, sent: number): string {
  const [one, many] = GROUP_THINGS[group]
  return `${pluralise(sent, one, many)} sent`
}

/** ", 2 sent", after the count of a group partly sent. */
export function alsoSent(sent: number): string {
  return ` · ${formatNumber(sent)} sent`
}

/** " · 1 didn't go", after the count of a group with a part that didn't go. */
export function alsoFailed(failed: number): string {
  return ` · ${formatNumber(failed)} didn't go`
}

/** A change: "Close date: from Fri 12 Mar 2027 to Fri 9 Apr 2027". */
export function changeWords(field: string, from: string | null, to: string): string {
  return `${field}: from ${from ?? NOT_SET} to ${to}`
}

/** A task's line: "Northwind fit-out · Jo Sample · by Fri 19 Dec". */
export function taskLine(project: string, owner: string | null, due: string): string {
  return `${project} · ${owner ?? NO_OWNER} · by ${due}`
}

/**
 * An action ticked done on Actions before the minutes went: the send still makes its HubSpot task,
 * then ticks it done, so HubSpot keeps the record (the server's `done`).
 */
export const DONE_ALREADY = 'Already done: the send makes its HubSpot task, then ticks it done.'
export const DONE_ALREADY_SENT = 'Already done: its HubSpot task was made, then ticked done.'

// --- The send ------------------------------------------------------------------------------------

export const SEND_ALL = 'Send to HubSpot and the team'
export const SEND_HUBSPOT = 'Send to HubSpot'
export const SEND_TEAM = 'Send to the team'
export const NOTHING_TO_SEND = 'Nothing to send'
export const SENDING = 'Sending'
export const SENDING_NOW = 'Sending the minutes.'
export const UNDONE = 'Nothing was sent.'
export const UNDO = 'Undo'
/** The phone's bar at the bottom, for a screen reader. */
export const SEND_REGION = 'Send the minutes'

/** The hold's line, counting down: "Sending in 5 s. Nothing has been sent yet." */
export function sendingIn(seconds: number): string {
  return `Sending in ${formatNumber(seconds)} s. Nothing has been sent yet.`
}

/**
 * The hold's short line, in the header beside Undo: "Sending in 5 s.", as Results' bulk add says
 * it. The long one would push the header onto two lines on a 1366px laptop; the line under What
 * goes out already says nothing leaves for 5 seconds.
 */
export function sendingSoon(seconds: number): string {
  return `Sending in ${formatNumber(seconds)} s.`
}

/**
 * What the send would do, under the parts: "Sends 6 tasks, 3 changes and a note on 14 deals in
 * HubSpot, and 7 emails to the team. Nothing leaves for 5 seconds: Undo stops it."
 */
export function sendsWords(counts: {
  tasks: number
  changes: number
  notes: number
  emails: number
}): string {
  const hubspot = [
    counts.tasks ? pluralise(counts.tasks, 'task') : null,
    counts.changes ? pluralise(counts.changes, 'change') : null,
    counts.notes ? `a note on ${pluralise(counts.notes, 'deal')}` : null,
  ].filter((part): part is string => part !== null)
  const team = counts.emails ? `${pluralise(counts.emails, 'email')} to the team` : null
  const inHubSpot = hubspot.length > 0 ? `${joinAnd(hubspot)} in HubSpot` : null
  const what = [inHubSpot, team].filter((part): part is string => part !== null)
  if (what.length === 0) return 'Nothing is ticked to send.'
  return `Sends ${what.join(', and ')}. Nothing leaves for 5 seconds: Undo stops it.`
}

// --- The summary ---------------------------------------------------------------------------------

export const SUMMARY = 'Summary'
export const EDIT = 'Edit'
export const EDIT_SUMMARY = 'Edit the summary'
export const EDIT_SUMMARY_LINE = "Goes in every email, after each person's own actions"
export const ONE_POINT_A_LINE = 'One point per line'
export const BACK_TO_AI = "Back to the AI's summary"
export const SAVE_CHANGES = 'Save changes'
export const CANCEL = 'Cancel'
export const CLOSE = 'Close'
export const SEND_SUMMARY = 'Send the summary'
export const PREVIEW = 'Preview'
export const NOBODY_GETS_IT = 'Nobody will get it'
export const TICK_PEOPLE = 'Tick people under "An email to each person".'
/**
 * Why nobody can get it, when no email can go: each address isn't a Contour one, the server's one
 * reason an email can't go (`NOT_CONTOUR` in the backend's `send.py`).
 */
export const NO_CONTOUR_ADDRESS = 'Emails go only to Contour addresses, and nobody here has one.'
/** Why nobody can get it, when there is no email at all: who gets one (the backend's `send.py`). */
export const NOBODY_TO_EMAIL = 'Nobody came, owns an action or is picked to get the minutes.'
export const OWN_ACTIONS_FIRST = 'Their own actions first, then this summary.'
export const NO_POINTS = 'Nothing was recorded.'
/** The points Add to the minutes added from the transcript, apart from the summary's own. */
export const ADDED_FROM_TRANSCRIPT = 'Added from the transcript'
/** Under Edit's box: those points aren't in it, and Edit can't take one off. */
export const ADDED_STAY =
  'Points added from the transcript stay in the summary, after these. To take one off, use its Undo under AI recommends.'
/** The summary went out while Edit was open: the server's 409 says the same in its own words. */
export const SUMMARY_FIXED = "The summary was emailed to the team, so it can't change now."
/** A summary point AI found, once the summary went out: Add to the minutes can't take it now. */
export const POINT_TOO_LATE = "The summary was emailed to the team, so this can't join it now."

/** "Goes to 7 people". */
export function goesToWords(people: number): string {
  return `Goes to ${pluralise(people, 'person', 'people')}`
}

/** "Came: Sam Sample, Jo Sample and Chris Sample." */
export function cameWords(names: readonly string[]): string {
  return names.length > 0 ? `${CAME}: ${joinAnd(names)}.` : 'Nobody was marked as there.'
}

// --- The email's preview -------------------------------------------------------------------------

export const EMAIL_PREVIEW = 'Email preview'
export const TO = 'To'
export const UNTICKED_EMAIL = "Unticked: this email won't be sent."
export const LOADING_EMAIL = 'Loading the email.'
export const EMAIL_FAILED = "The email couldn't be loaded right now."

// --- What AI found -------------------------------------------------------------------------------

export const AI_RECOMMENDS = 'AI recommends'
export const MISSED = 'The live notes missed'
export const NOT_NOW = 'Not now'
export const WHICH_PROJECT = 'Which project?'
export const WHO_OWNS_IT = 'Who owns this?'
export const PICK = 'Pick one'
export const INVITE_TITLE = 'Recorded on Teams, Zoom or Google Meet?'
export const INVITE_LINE =
  'Upload the transcript. AI adds anything the live notes missed and recommends next steps, each with the words it heard.'
export const NOTHING_FOUND = 'AI found nothing the live notes missed, and nothing to recommend.'
export const AI_OFF_RECOMMENDS = 'AI is off, so there are no recommendations this time.'

/** "From the Microsoft Teams transcript". */
export function fromTranscript(source: string | null): string {
  const name = source ? SOURCE_NAMES[source as keyof typeof SOURCE_NAMES] : undefined
  return name ? `From the ${name} transcript` : 'From the transcript'
}

/** "Priya Sample, 09:33". */
export function saidWords(by: string | null, at: string | null): string {
  return [by, at].filter((part): part is string => Boolean(part)).join(', ')
}

// --- Upload a transcript -------------------------------------------------------------------------

export const UPLOAD = 'Upload a transcript'
export const READ_IT = 'Read it with AI'
export const READ_TIME = 'About a minute for an hour of talk.'
export const NOT_KEPT = "The transcript is read once and isn't kept. Only what AI found is saved."
export const WHERE_FROM = 'Where is it from?'
export const DROP_HERE = 'Drag the transcript here'
export const KINDS = 'A .vtt, .srt, .txt or .docx file, 1 MB at most.'
export const PDF_LINE = 'For a PDF, paste its text.'
export const CHOOSE_FILE = 'Choose a file'
export const PASTE_INSTEAD = 'Or paste the text'
export const HIDE_PASTE = 'Hide the text box'
export const PASTE_LABEL = 'Paste the transcript'
export const PASTE_EXAMPLE = "Sam Sample 09:02: Let's start with last week's actions."
export const REMOVE = 'Remove'
export const WHAT_AI_FOUND = 'What AI found'
export const READING_TITLE = 'AI is reading the transcript'
export const DONE = 'Done'
export const OPEN_MEETINGS_ONLY = 'Only a meeting that ended can take a transcript.'

/** The step: "Step 1 of 3". */
export function stepWords(step: number): string {
  return `Step ${formatNumber(step)} of 3`
}

/** "2 actions the live notes missed, and 4 recommendations." */
export function foundWords(missed: number, recommends: number): string {
  if (missed === 0 && recommends === 0) return NOTHING_FOUND
  const parts = [
    missed > 0 ? `${pluralise(missed, 'action')} the live notes missed` : null,
    recommends > 0 ? pluralise(recommends, 'recommendation') : null,
  ].filter((part): part is string => part !== null)
  return `${parts.join(', and ')}.`
}

/** "14 of 18 projects came up. Nothing goes to HubSpot until you send." */
export function cameUpWords(discussed: number, projects: number): string {
  return `${ofWords(discussed, projects)} projects came up. Nothing goes to HubSpot until you send.`
}

/** "214 KB". */
export function sizeWords(bytes: number): string {
  if (bytes < 1000) return `${formatNumber(bytes)} bytes`
  return `${formatNumber(Math.round(bytes / 1000))} KB`
}

export const SOURCE_NAMES = {
  teams: 'Microsoft Teams',
  zoom: 'Zoom',
  meet: 'Google Meet',
  other: 'Other',
} as const

/** How to get the file from each place (the prototype's lines). */
export const SOURCE_HOW = {
  teams: 'In Teams, open the meeting chat, then Recap, then Transcript, and download it.',
  zoom: 'In Zoom, open Recordings, pick the meeting and download its transcript.',
  meet: "Google Meet saves the transcript as a Google Doc in the organiser's Drive. Download it as a .docx file.",
  other: 'Any text file works, from any note-taker.',
} as const

/** The server's words for a file it would refuse, said before it is sent. */
export const TOO_BIG =
  'The file is over 1 MB. Upload a smaller one, or paste the part about the key projects.'
export const WRONG_KIND = 'Upload a .vtt, .srt, .txt or .docx file, or paste the text.'

// --- Earlier meetings ----------------------------------------------------------------------------

export const NO_EARLIER = 'No earlier meetings yet.'
export const NO_EARLIER_LINE = 'Each meeting after this one keeps its minutes here, folded.'
export const ACTIONS_AGREED = 'Actions agreed'
export const NO_ACTIONS = 'No actions were agreed.'
export const LOADING_ACTIONS = 'Loading the actions.'
export const ACTIONS_FAILED = "The actions couldn't be loaded right now."
export const DONE_WORD = 'Done'
export const CLOSED_WORD = 'Closed'
export const LATE_WORD = 'Late'
export const OPEN_WORD = 'Open'

/** "6 came · BD this quarter A$18.2M". */
export function earlierLine(came: number, bd: string): string {
  return `${formatNumber(came)} came · BD this quarter ${bd}`
}

/** "5 of 7 actions done". */
export function actionsDoneWords(done: number, all: number): string {
  return `${formatNumber(done)} of ${pluralise(all, 'action')} done`
}

// --- Shared --------------------------------------------------------------------------------------

/** "a, b and c". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`
}
