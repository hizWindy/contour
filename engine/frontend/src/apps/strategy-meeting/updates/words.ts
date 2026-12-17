/**
 * Status updates' words (PLAN-V38 Part 3, "Words on screen"), in one place, with the few rules
 * that pick between them. Plain data, no screen, so each case is tested on its own
 * (`words.test.ts`). Every word is Al-khair's to change at the look.
 *
 * - **True to where a save goes:** "to HubSpot" only when every update it saves goes to HubSpot
 *   (each card's `goes_to_hubspot`). A status kept in Contour HQ says so.
 * - **"AI", never the model's name,** and AI's draft carries the AI-made mark on the card.
 */
import type {
  StrategyNextAction,
  StrategyTeamProject,
  StrategyTeamRow,
  StrategyUpdate,
  StrategyUpdateField,
  StrategyUpdatePlace,
  StrategyUpdates,
} from '@/api/hooks/strategy-updates'
import { formatShortDate, formatTime, melbourneDate, pluralise } from '@/lib/format'
import { formatMoney } from '@/lib/money'
import { dayWords, firstName, NO_STATUS, NOT_SET, readyWords } from '../kit/words'
import { nextDay } from '../now-words'

export { NO_STATUS, NOT_SET }

// --- The page --------------------------------------------------------------------------------

export const YOUR_UPDATES = 'Your updates'
export const THE_TEAM = 'The team'
export const UPDATES_TABS_LABEL = 'Your updates or the team'
export const DRAFTS_TO_CHECK = 'Drafts to check'
export const LOADING_UPDATES = 'Loading your updates.'
export const UPDATES_FAILED = "Your updates couldn't be loaded right now."
export const LOADING_TEAM = "Loading the team's progress."
export const TEAM_FAILED = "The team's progress couldn't be loaded right now."
export const SEE_KEY_PROJECTS = 'See key projects'
export const BACK_TO_TODAY = 'Back to Today'
export const SEE_THE_TEAM = 'See the team'
export const VIEWER_LINE = 'As a Viewer, you can read these updates, and change or save nothing.'

/** The meeting's day and time from the page's day: "tomorrow, Tue 22 Dec, 9:00 am". */
export function meetingWhen(meetingOn: string, meetingAt: string, today: string): string {
  const time = formatTime(meetingAt)
  if (meetingOn === today) return `today, ${time}`
  if (meetingOn === nextDay(today)) return `tomorrow, ${dayWords(meetingOn, today)}, ${time}`
  return `on ${dayWords(meetingOn, today)}, ${time}`
}

/** The save bar's line: "Your key projects, ready for the strategy meeting tomorrow, Tue 22 Dec, 9:00 am." */
export function pageLine(page: StrategyUpdates, today: string = melbourneDate()): string {
  return `Your key projects, ready for the strategy meeting ${meetingWhen(page.meeting_on, page.meeting_at, today)}.`
}

/** "You're ready for tomorrow.", or the meeting's own day when it isn't tomorrow. */
export function readyFor(meetingOn: string, today: string = melbourneDate()): string {
  if (meetingOn === nextDay(today)) return "You're ready for tomorrow."
  if (meetingOn === today) return "You're ready for today's meeting."
  return `You're ready for the meeting on ${dayWords(meetingOn, today)}.`
}

/** Under "You're ready": "All 4 of your key projects are up to date." */
export function allUpToDate(total: number, kept: number): string {
  const all =
    total === 1
      ? 'Your key project is up to date.'
      : `All ${String(total)} of your key projects are up to date.`
  if (kept === 0) return all
  return `${all} You kept ${kept === 1 ? '1 old update' : `${String(kept)} old updates`}.`
}

/** The tab's own count: "2 to check", or "All 4 ready". */
export function mineTabCount(toCheck: number, total: number): string | null {
  if (total === 0) return null
  if (toCheck > 0) return `${String(toCheck)} to check`
  return total === 1 ? 'Ready' : `All ${String(total)} ready`
}

/** The team tab's count: "4 of 6 ready". */
export function teamTabCount(rows: readonly StrategyTeamRow[]): string | null {
  if (rows.length === 0) return null
  return readyWords(rows.filter((row) => row.mark === 'ready').length, rows.length)
}

// --- Nothing of mine on the list ---------------------------------------------------------------

export const NO_KEY_PROJECTS_YET = 'No key projects yet.'
export const NO_KEY_PROJECTS_LINE =
  'Your updates show here once the list has key projects, the day before each meeting.'
export const SET_UP_KEY_PROJECTS = 'Set up Key projects'
export const NONE_YOURS = 'None of the key projects is yours.'
export const NONE_YOURS_LINE =
  "Your updates show here when you're a key project's BD rep or Client relations rep in HubSpot. You can still see who's ready."
export const NO_HUBSPOT_USER_LINE =
  "Your account has no HubSpot user, so no key project is yours to update. You can still see who's ready. Your Platform admin can set your HubSpot user."

// --- The tiles ---------------------------------------------------------------------------------

export const NOT_STARTED = 'Not started'
export const NOBODY = 'Nobody'
export const EVERYONE_STARTED = 'Everyone has started their updates.'
export const YOURS_UP_TO_DATE = 'Yours, already up to date'
export const NONE_YET = 'None yet'
export const UP_TO_DATE_LATER =
  'A project shows here once its update is saved, or when nothing is new since it.'
export const REMINDED = 'Reminded'

/** "Strategy meeting tomorrow, 9:00 am". */
export function meetingTileTitle(page: StrategyUpdates, today: string = melbourneDate()): string {
  const time = formatTime(page.meeting_at)
  if (page.meeting_on === today) return `Strategy meeting today, ${time}`
  if (page.meeting_on === nextDay(today)) return `Strategy meeting tomorrow, ${time}`
  return `Strategy meeting on ${dayWords(page.meeting_on, today)}, ${time}`
}

/** "16 of 18 projects ready", or "No key projects yet". */
export function projectsReady(ready: number, projects: number): string {
  if (projects === 0) return 'No key projects yet'
  return `${String(ready)} of ${pluralise(projects, 'project')} ready`
}

/** "Remind Jo". */
export function remindName(name: string): string {
  return `Remind ${firstName(name)}`
}

/** A person who hasn't started: "0 of 4 ready. AI has drafted all 4, so it takes about 2 minutes." */
export function notStartedLine(total: number, drafted: number): string {
  const ready = `${readyWords(0, total)}.`
  if (drafted <= 0) return ready
  if (total === 1) return `${ready} AI has drafted it, so it takes about a minute.`
  const which = drafted >= total ? `all ${String(total)}` : `${String(drafted)} of ${String(total)}`
  return `${ready} AI has drafted ${which}, so it takes about 2 minutes.`
}

/** Several people who haven't started: "Jo Sample and Pat Sample: 0 of 7 ready." */
export function notStartedPeople(names: readonly string[], total: number): string {
  const listed =
    names.length <= 2
      ? names.join(' and ')
      : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`
  return `${listed}: ${readyWords(0, total)}.`
}

/** Why one of mine is already up to date: "Nothing new since your update on 11 Dec". */
export function upToDateWhy(
  reason: 'updated' | 'nothing_new',
  savedAt: string | null,
  today: string = melbourneDate(),
): string {
  if (reason === 'nothing_new') {
    return savedAt
      ? `Nothing new since your update on ${formatShortDate(savedAt, today)}`
      : 'Nothing new since the last update'
  }
  if (!savedAt) return 'Saved'
  return melbourneDate(savedAt) === today
    ? `Saved today, ${formatTime(savedAt)}`
    : `Saved ${formatShortDate(savedAt, today)}`
}

// --- The drafts --------------------------------------------------------------------------------

export const AI_DRAFTED = 'AI drafted these from your latest calls, call notes and meetings.'
export const AI_OFF = "AI drafts are off, so each draft is your last update and what's new since."
export const CODE_DRAFTED = "Each draft is your last update and what's new since."
export const WILL_BE_SAVED = 'Will be saved'
export const EDITED_WILL_BE_SAVED = 'Edited, will be saved'
export const KEEPING_OLD = 'Keeping the old update'
export const SAVED = 'Saved'
export const NOT_SAVED = 'Not saved'
export const SAVING_BADGE = 'Saving'
export const DRAFT = 'Draft'
export const EDIT = 'Edit'
export const KEEP_THE_OLD_ONE = 'Keep the old one'
export const USE_THE_DRAFT = 'Use the draft'
export const DONT_FILL = "Don't fill"
export const FILL_IT = 'Fill it'
export const TRY_AGAIN = 'Try again'
export const NO_NEXT_ACTION = 'No next action'
export const NEXT_ACTION = 'Next action'
export const BUSINESS_DEVELOPMENT = 'Business development'
export const CLIENT_RELATIONS = 'Client relations'
export const FOCUS_FOLLOW_UP = 'Focus follow-up'
export const STRATEGY_BY = 'Strategy by'
export const CONTRACT_BY = 'Contract by'
export const PREVIOUS_DRAFT = 'Previous draft'
export const NEXT_DRAFT = 'Next draft'

/**
 * Each section's title, as Key projects names it (choice 16): the line its colour mark starts, on
 * a card and on the team's rows (choice 33, as the prototype's card shows it).
 */
export const SECTION_NAMES: Record<StrategyUpdate['section'], string> = {
  bd_now: 'To handover/strategy this quarter',
  bd_next: 'To handover/strategy next quarter',
  bd_focus: 'Focus follow-up projects',
  cr_now: 'To contract this quarter',
  cr_next: 'To contract next quarter',
}

/** A key date of the card: BD's strategy date, or CR's contract date ("Contract by"). */
export function keyDate(card: StrategyUpdate, today: string = melbourneDate()): string {
  if (card.group === 'cr') {
    return `${CONTRACT_BY} ${card.close_on ? formatShortDate(card.close_on, today) : NOT_SET.toLowerCase()}`
  }
  const day = card.strategy_on ?? null
  return `${STRATEGY_BY} ${day ? formatShortDate(day, today) : NOT_SET.toLowerCase()}`
}

/** The card's state, in its badge's words. */
export function stateWords(card: StrategyUpdate): string {
  switch (card.state) {
    case 'saved':
      return SAVED
    case 'not_saved':
      return NOT_SAVED
    case 'saving':
      return SAVING_BADGE
    case 'draft':
      if (card.choice === 'keep_old') return KEEPING_OLD
      return card.choice === 'own' ? EDITED_WILL_BE_SAVED : WILL_BE_SAVED
  }
}

/** "From the call with their CFO on 12 Dec.": what AI's draft is mostly from. */
export function draftSource(source: string | null): string | null {
  if (!source) return null
  return `From ${source}.`
}

/** "In HubSpot now, updated 10 Dec", or "Kept in Contour HQ, updated 10 Dec". */
export function nowHead(card: StrategyUpdate, today: string = melbourneDate()): string {
  const head = card.now.where === 'hubspot' ? 'In HubSpot now' : 'In Contour HQ now'
  return card.now.saved_at ? `${head}, updated ${formatShortDate(card.now.saved_at, today)}` : head
}

/** A deal field's value in words: a day, money, a rating, a place on the list. */
export function fieldValue(field: StrategyUpdateField, today: string = melbourneDate()): string {
  if (field.clears) return 'empty'
  switch (field.field) {
    case 'close_date':
    case 'strategy_on':
      return field.value_on ? dayWords(field.value_on, today) : NOT_SET
    case 'amount':
      return field.value_cents !== null ? centsWords(field.value_cents) : NOT_SET
    case 'rating':
      return field.value_int !== null ? `${String(field.value_int)} of 5` : NOT_SET
    case 'group':
      return field.value_text === 'cr' ? CLIENT_RELATIONS : BUSINESS_DEVELOPMENT
    case 'focus':
      return field.value_flag ? 'yes' : 'no'
    case 'take_off':
      return 'off the list'
  }
}

/** "A$1,250,000": money in whole dollars, from cents, as the app writes money. */
export function centsWords(cents: number): string {
  return formatMoney(centsToDecimal(cents), { currency: 'AUD', decimals: 0 })
}

/** "A$1250000.00": cents as the money part takes them, a decimal string. */
export function centsToDecimal(cents: number | null): string | null {
  if (cents === null) return null
  const sign = cents < 0 ? '-' : ''
  const whole = Math.trunc(Math.abs(cents) / 100)
  const part = Math.abs(cents) % 100
  return `${sign}${String(whole)}.${String(part).padStart(2, '0')}`
}

/** AI's fill of an empty field: "Also fills an empty field: Contract by → Fri 18 Jun 2027". */
export function fillWords(field: StrategyUpdateField, today: string = melbourneDate()): string {
  return `Also fills an empty field: ${field.label} → ${fieldValue(field, today)}`
}

/** "Contract by stays empty." after "Don't fill". */
export function staysEmpty(field: StrategyUpdateField): string {
  return `${field.label} stays empty.`
}

/** Under a date in Edit that AI would fill: what the save does with it, and that a date wins. */
export function fillHelp(field: StrategyUpdateField, today: string = melbourneDate()): string {
  const value = fieldValue(field, today)
  return field.fill
    ? `AI fills it with ${value} when you save. A date here replaces it.`
    : `AI suggested ${value}. It stays empty unless you set a date.`
}

/** The rep's own changes: "Also changes: Rating to 4 of 5, Strategy by to Fri 18 Dec." */
export function changesWords(
  fields: readonly StrategyUpdateField[],
  today: string = melbourneDate(),
): string | null {
  const mine = fields.filter((field) => field.source === 'rep')
  if (mine.length === 0) return null
  const parts = mine.map((field) => {
    if (field.field === 'take_off') return 'takes it off the list'
    if (field.field === 'focus') {
      return field.value_flag ? `marks it ${FOCUS_FOLLOW_UP}` : `takes it out of ${FOCUS_FOLLOW_UP}`
    }
    if (field.clears) return `empties ${field.label}`
    return `${field.label} to ${fieldValue(field, today)}`
  })
  return `Also changes: ${parts.join(', ')}.`
}

/** One next action: "Send the revised plan · Fri 18 Dec · Jo". */
function actionWords(action: StrategyNextAction, today: string): string {
  return [
    action.what,
    action.due_on ? dayWords(action.due_on, today) : null,
    action.owner ? firstName(action.owner.name) : null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

/** The next action there now: its parts, or its words when it has none (one too long to keep). */
function nowWords(card: StrategyUpdate, today: string): string {
  if (card.now.action) return actionWords(card.now.action, today)
  return card.now.next_action ?? NO_NEXT_ACTION
}

/**
 * The next action a save keeps, in words: "Send the revised plan · Fri 18 Dec · Jo".
 *
 * - **Kept:** keeping the old update keeps its next action too, so a kept card names the one there
 *   now.
 * - **"No next action"** in Edit keeps none, so the card says so, never the draft's.
 * - **Otherwise** the person's own, the draft's, or with neither, the one there now.
 */
export function nextActionWords(card: StrategyUpdate, today: string = melbourneDate()): string {
  if (card.choice === 'keep_old') return nowWords(card, today)
  if (card.no_next_action) return NO_NEXT_ACTION
  const action = card.next_action ?? card.draft.next_action
  return action ? actionWords(action, today) : nowWords(card, today)
}

// --- Saving -------------------------------------------------------------------------------------

export const CHECKING = 'Checking…'
export const SAVING = 'Saving…'
export const SAVE_TO_HUBSPOT = 'Save to HubSpot'
export const SAVE = 'Save'
export const CONFIRM_THE_OLD_ONE = 'Confirm the old update'
export const CONFIRM_AND_FINISH = 'Confirm and finish'
export const NOTHING_SAVED = 'Nothing was saved.'

/** What a save covers: how many change, how many keep their old update, and where they go. */
export interface SaveSum {
  /** Updates that change: AI's draft or the rep's own words. */
  changing: number
  /** Updates that keep the old one: saving confirms them. */
  kept: number
  /** Every changing update goes to HubSpot. */
  toHubSpot: boolean
  /**
   * Nothing goes to HubSpot: every update is kept in Contour HQ. A kept update counts too, as its
   * fills and other changes still save, in HubSpot when their fields are there (T3-5).
   */
  inContour: boolean
}

export function sumOf(cards: readonly StrategyUpdate[]): SaveSum {
  const changing = cards.filter((card) => card.choice !== 'keep_old')
  return {
    changing: changing.length,
    kept: cards.length - changing.length,
    toHubSpot: changing.length > 0 && changing.every((card) => card.goes_to_hubspot),
    inContour: cards.every((card) => !card.goes_to_hubspot),
  }
}

/** The save bar's one button: "Save 2 updates to HubSpot", "Save 1 update", "Confirm and finish". */
export function saveLabel(sum: SaveSum): string {
  if (sum.changing === 0) return CONFIRM_AND_FINISH
  const what = sum.changing === 1 ? 'Save 1 update' : `Save ${String(sum.changing)} updates`
  return sum.toHubSpot ? `${what} to HubSpot` : what
}

/** A phone's button for the draft on screen. */
export function saveOneLabel(card: StrategyUpdate): string {
  if (card.state === 'not_saved') return TRY_AGAIN
  if (card.choice === 'keep_old') return CONFIRM_THE_OLD_ONE
  return card.goes_to_hubspot ? SAVE_TO_HUBSPOT : SAVE
}

/**
 * Under the drafts: what the save will do, in one to three sentences. A kept update keeps its
 * words and its next action, but its fills and the person's other changes are still saved, so
 * they count too.
 */
export function saveLine(
  cards: readonly StrategyUpdate[],
  places: readonly StrategyUpdatePlace[],
): string | null {
  if (cards.length === 0) return null
  const sum = sumOf(cards)
  const kept = sum.kept === 1 ? 'the old update' : `${String(sum.kept)} old updates`
  const fills = cards.flatMap((card) =>
    card.fields.filter((field) => field.source === 'ai' && field.fill),
  ).length
  const changes = cards.flatMap((card) =>
    card.fields.filter((field) => field.source === 'rep'),
  ).length
  const also = [
    fills > 0 ? `fills ${fills === 1 ? '1 empty field' : `${String(fills)} empty fields`}` : null,
    changes > 0
      ? `changes ${changes === 1 ? '1 other field' : `${String(changes)} other fields`}`
      : null,
  ].filter((part): part is string => Boolean(part))
  const alsoLine = also.length > 0 ? ` It also ${also.join(' and ')}.` : ''
  if (sum.changing === 0) {
    return `You're keeping ${sum.kept === 2 ? 'both old updates' : kept}. Saving confirms ${sum.kept === 1 ? 'it is' : 'they are'} still right.${alsoLine}`
  }
  const statusInHubSpot = places.some(
    (place) => place.field === 'status' && place.where === 'hubspot',
  )
  const count = sum.changing === 1 ? '1 update' : `${String(sum.changing)} updates`
  const first = statusInHubSpot
    ? `${count} will go to HubSpot.`
    : `${count} will be saved in Contour HQ.`
  const keeping = sum.kept > 0 ? ` You're keeping ${kept}.` : ''
  return `${first}${alsoLine}${keeping}`
}

/** While the 5 seconds run: "Saving to HubSpot in 5 s. Nothing has been sent yet." */
export function holdWords(sum: SaveSum): (seconds: number) => string {
  return (seconds) => {
    const s = String(seconds)
    if (sum.changing === 0) return `Confirming in ${s} s. Nothing has been saved yet.`
    if (sum.toHubSpot) return `Saving to HubSpot in ${s} s. Nothing has been sent yet.`
    return `Saving in ${s} s. Nothing has been saved yet.`
  }
}

/** Once saved: "Saved to HubSpot at 4:12 pm". */
export function savedLine(at: string, sum: SaveSum): string {
  const time = formatTime(at)
  if (sum.changing === 0) return `Confirmed at ${time}`
  if (sum.toHubSpot) return `Saved to HubSpot at ${time}`
  if (sum.inContour) return `Saved in Contour HQ at ${time}`
  return `Saved at ${time}`
}

/** Some of a save didn't go: "1 update wasn't saved. Its card says why." */
export function notSavedLine(count: number): string {
  return count === 1
    ? "1 update wasn't saved. Its card says why."
    : `${String(count)} updates weren't saved. Each card says why.`
}

// --- Edit ---------------------------------------------------------------------------------------

export const EDIT_THE_UPDATE = 'Edit the update'
export const STATUS_UPDATE = 'Status update'
export const USE_THIS_INSTEAD = 'Use this instead'
export const BACK_TO_AI_DRAFT = "Back to the AI's draft"
export const BACK_TO_DRAFT = 'Back to the draft'
export const WHAT = 'What'
export const BY_WHEN = 'By when'
export const WHO = 'Who'
export const THE_DEAL = 'The deal'
export const PLACE_ON_THE_LIST = 'Place on the list'
export const TAKE_IT_OFF = 'Take it off the list'
export const RATING = 'Rating'
export const CANCEL = 'Cancel'
export const SAVE_CHANGES = 'Save changes'
export const SAVING_CHANGES = 'Saving changes…'
export const WRITE_THE_UPDATE = 'Write the update, or go back to the draft.'
export const LIST_IN_HUBSPOT = 'Its place on the list follows HubSpot, so it changes there.'
export const NOBODY_PICKED = 'Nobody yet'

/** The pop-up's last line: nothing leaves until the save. */
export function editFootLine(statusInHubSpot: boolean, phone: boolean): string {
  const first = statusInHubSpot ? 'Nothing goes to HubSpot yet.' : 'Nothing is saved yet.'
  return phone
    ? `${first} Your changes go with this update when you save it.`
    : `${first} Your changes go with the others when you save.`
}

/** Under "The deal": where its fields are kept, from the field map. */
export function dealPlacesLine(places: readonly StrategyUpdatePlace[]): string | null {
  const wanted = new Set(['close_date', 'strategy_on', 'rating', 'list'])
  const shown = places.filter((place) => wanted.has(place.field))
  const name = (place: StrategyUpdatePlace) =>
    place.field === 'list' ? 'the place on the list' : place.label
  const join = (names: string[]) =>
    names.length <= 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`
  const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
  const hubspot = shown.filter((place) => place.where === 'hubspot').map(name)
  const contour = shown.filter((place) => place.where === 'contour').map(name)
  const parts = [
    hubspot.length > 0
      ? `${capital(join(hubspot))} ${hubspot.length === 1 ? 'goes' : 'go'} to HubSpot.`
      : null,
    contour.length > 0
      ? `${capital(join(contour))} ${contour.length === 1 ? 'stays' : 'stay'} in Contour HQ.`
      : null,
  ].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(' ') : null
}

// --- The team -----------------------------------------------------------------------------------

export const TEAM_LINE_AI =
  "AI drafts everyone's updates the day before, so getting ready takes about 2 minutes."
export const TEAM_LINE_CODE =
  'Everyone gets a draft of each update the day before, so getting ready takes about 2 minutes.'
export const REMIND_LINE = 'Remind sends one more reminder by email, with a link to their drafts.'
export const REMIND = 'Remind'
export const CHECK_YOURS = 'Check yours'
export const YOU = '(you)'
export const NOBODY_ON_THE_TEAM = 'Nobody owns a key project yet.'
export const NOBODY_ON_THE_TEAM_LINE =
  'Each person who owns a key project shows here, with how many of theirs are ready.'

export const MARK_WORDS = {
  ready: 'Ready',
  in_progress: 'In progress',
  not_started: 'Not started',
} as const satisfies Record<StrategyTeamRow['mark'], string>

/** My own row's mark, while I have drafts to check: "2 drafts to check". */
export function myMark(row: StrategyTeamRow): string {
  const left = row.total - row.ready
  if (row.mark === 'ready' || left <= 0) return MARK_WORDS.ready
  return left === 1 ? '1 draft to check' : `${String(left)} drafts to check`
}

/** "Last saved 10 Dec", or "Nothing saved yet". */
export function lastSaved(at: string | null, today: string = melbourneDate()): string {
  if (!at) return 'Nothing saved yet'
  return melbourneDate(at) === today
    ? `Last saved today, ${formatTime(at)}`
    : `Last saved ${formatShortDate(at, today)}`
}

/** The row's fold: "Show Jo's projects", or "Show your projects". */
export function foldWords(row: StrategyTeamRow, open: boolean): string {
  const whose = row.is_me ? 'your' : `${firstName(row.person.name)}'s`
  return `${open ? 'Hide' : 'Show'} ${whose} projects`
}

/** A project's state under a person's row. */
export function teamProjectState(project: StrategyTeamProject, mine: boolean): string {
  switch (project.state) {
    case 'up_to_date':
      return 'Up to date'
    case 'not_saved':
      return NOT_SAVED
    case 'draft_waiting':
      return mine ? 'Your draft to check' : 'Draft waiting'
  }
}

/** When its update was last saved: "Updated 24 Nov", or "Nothing new since 8 Dec". */
export function teamProjectWhen(
  project: StrategyTeamProject,
  today: string = melbourneDate(),
): string | null {
  if (!project.saved_at) return null
  const day = formatShortDate(project.saved_at, today)
  return project.ready_reason === 'nothing_new' ? `Nothing new since ${day}` : `Updated ${day}`
}
