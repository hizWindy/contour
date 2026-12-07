/**
 * Calendar's words (PLAN-V35 Part 6, "Words on screen"), in one place, so a name reads the same in
 * the menu, on the page, in the profile menu, on Home and in People. Plain data with no imports:
 * the module is in the first visit, and takes its few words from here.
 */

export const CALENDAR = 'Calendar'
export const CALENDAR_PATH = '/calendar'

/** What the project does, on Home's card and in the menu. */
export const CALENDAR_DESCRIPTION = 'Shows your Outlook week, with the client meetings booked here.'
export const CALENDAR_PURPOSE = 'See your Outlook week and the client meetings booked here.'

/**
 * The words Ctrl+K also finds the tab by. Not "meetings" (the Assistant's page) and not
 * "schedule" (Admin's Schedules): Enter takes the first match, so a shared word would open the
 * wrong page.
 */
export const CALENDAR_KEYWORDS = [
  'outlook',
  'open calendar',
  'week',
  'diary',
  'events',
  'connect outlook',
]

// --- The plan's own words ---------------------------------------------------------------------

export const CONNECT = 'Connect Outlook calendar'
export const OUTLOOK_CONNECTED = 'Outlook connected'
export const DISCONNECT = 'Disconnect'
export const BOOKED_HERE = 'Booked here'
export const BOOK_A_MEETING = 'Book a meeting'

/** The Calendar tab with the booking card open, as Home's quick action and Ctrl+K open it. */
export const BOOK_PARAM = 'book'
export const BOOK_HREF = `${CALENDAR_PATH}?${BOOK_PARAM}=1`

/** A booked event's buttons on the week view. */
export const BRIEF = 'Brief'
export const MOVE = 'Move'
export const CANCEL_MEETING = 'Cancel meeting'

// --- Connect and disconnect -------------------------------------------------------------------

/** The button while Microsoft's address is on its way, and while the browser leaves. */
export const OPENING_MICROSOFT = 'Opening Microsoft'
/** The profile menu's own Disconnect: the menu has other rows, so it says what it disconnects. */
export const DISCONNECT_OUTLOOK = 'Disconnect Outlook calendar'
export const OUTLOOK_NEEDS_SIGN_IN = 'Outlook needs a new sign-in'
export const DISCONNECTING = 'Disconnecting'

export const DISCONNECTED = 'Outlook calendar disconnected.'

export const DISCONNECT_MINE_TITLE = 'Disconnect your Outlook calendar?'
export const DISCONNECT_MINE_WORDS =
  "Contour deletes your saved Microsoft sign-in. It can't read your calendar or book meetings in it until you connect again. Meetings already booked stay in Outlook."

/** Microsoft's address wasn't one: nothing is opened. */
export const BAD_ADDRESS_TITLE = "Microsoft's sign-in couldn't be opened"
export const BAD_ADDRESS_WORDS = 'Nothing was connected. Tell an admin.'

/** What the Calendar tab says once, after Microsoft sends the browser back (`?outlook=`). */
export type ConnectResult = 'connected' | 'cancelled' | 'refused' | 'failed' | 'off'

export const RESULT_WORDS: Readonly<Record<ConnectResult, { title: string; detail: string }>> = {
  connected: { title: 'Outlook connected.', detail: 'Your week is on this page.' },
  cancelled: {
    title: 'You stopped the Microsoft sign-in.',
    detail: 'Nothing was connected. Start again when you are ready.',
  },
  refused: {
    title: "That sign-in couldn't be finished.",
    detail:
      'It took longer than 10 minutes, or it came back in another browser. Nothing was saved. Start again from this page.',
  },
  failed: {
    title: "Microsoft didn't finish the sign-in.",
    detail: 'Nothing was saved. Try again in a minute.',
  },
  off: {
    title: "Calendar isn't set up yet.",
    detail: "An admin needs to add Contour's Microsoft app.",
  },
}

/** A sign-in that didn't connect: the page keeps a note for it. */
export type ConnectTrouble = Exclude<ConnectResult, 'connected'>

export function readResult(value: string | null): ConnectResult | null {
  return value !== null && Object.hasOwn(RESULT_WORDS, value) ? (value as ConnectResult) : null
}

export const CLOSE_NOTE = 'Close this note'

// --- The page's states ------------------------------------------------------------------------

export const PAGE_DESCRIPTION = 'Your week in Outlook, with the client meetings booked here.'

export const OFF_TITLE = "Calendar isn't set up yet."
export const CONNECT_TITLE = 'Connect your Outlook calendar to see your week here.'
export const CONNECT_WORDS =
  'Contour reads your calendar to show your week and to find free times, and books a meeting in it only when you ask. You sign in at Microsoft, and you can disconnect at any time.'
export const RECONNECT_TITLE = 'Sign in to Microsoft again.'
export const RECONNECT_WORDS =
  'Microsoft no longer accepts the saved sign-in. Connect your Outlook calendar again.'
export const WEEK_FAILED = "Your week couldn't be loaded."
export const LOADING_WEEK = 'Loading your week.'
export const EMPTY_WEEK = 'Nothing in your Outlook this week.'

/**
 * The server's own words for a state, without the sentence the title already says ("Calendar
 * isn't set up yet. An admin needs to…" under that same title would say it twice).
 */
export function underTitle(title: string, words: string | null | undefined): string | null {
  const text = (words ?? '').trim()
  if (text === '') return null
  const rest = text.startsWith(title) ? text.slice(title.length).trim() : text
  return rest === '' ? null : rest
}

// --- The week view ----------------------------------------------------------------------------

export const PREVIOUS_WEEK = 'Previous week'
export const NEXT_WEEK = 'Next week'
export const THIS_WEEK = 'This week'
export const CHANGE_WEEK = 'Change week'
export const SYNC = 'Sync'
export const SYNCING = 'Syncing'
export const ALL_DAY = 'All day'
export const TODAY = 'Today'
export const NOW = 'Now'
export const TENTATIVE = 'Tentative'
export const FREE = 'Free'
export const OUTSIDE_HOURS = 'Outside working hours'

/** What each mark means, under the week. */
export const MARK_WORDS = {
  booked: 'A client meeting booked in Contour.',
  tentative: 'Not confirmed yet in Outlook.',
  free: 'Outlook shows this time as free.',
} as const

export function checkedWords(time: string): string {
  return `Checked ${time}`
}

/** "Times are in Perth time (AWST), your Outlook's time zone." */
export function zoneNote(zone: string): string {
  return `Times are in ${zone}, your Outlook's time zone.`
}

/** The grid's name for a screen reader: "Week of 7 to 13 December 2026, hour by hour". */
export function gridName(week: string): string {
  return `Week of ${week}, hour by hour`
}

export const CONTINUES_FROM_BEFORE = 'started earlier'
export const CONTINUES_AFTER = 'goes on after'

// --- Home -------------------------------------------------------------------------------------

export const OPEN_CALENDAR = 'Open Calendar'
export const LOADING_CALENDAR = 'Loading your calendar.'
export const HOME_CONNECT_WORDS = 'Connect your Outlook calendar to see your day here.'
export const HOME_FAILED = "Your calendar couldn't be loaded. Open Calendar to try again."
export const TOMORROW = 'Tomorrow'
export const UNTIL = 'Until'

/** "And 2 more." under the card's rows. */
export function moreWords(count: number): string {
  return `And ${String(count)} more.`
}

/** "Nothing left today, and nothing on Monday.", or "Nothing left today, and nothing tomorrow." */
export function nothingOn(nextDay: string): string {
  return nextDay === TOMORROW
    ? 'Nothing left today, and nothing tomorrow.'
    : `Nothing left today, and nothing on ${nextDay}.`
}

/** The phone Home's status line: "**2 events** left today". */
export const EVENTS_LEFT_TODAY = {
  noun: ['event', 'events'],
  tail: 'left today',
} as const
export const NOTHING_LEFT_TODAY = 'Nothing left today'
export const OUTLOOK_NOT_CONNECTED = "Outlook isn't connected"
