/**
 * Card coding's words on screen (PLAN-V35 "Words on screen", choices 20 to 25), in one place, so a
 * line reads the same in the list, in its panel and in a notice. Plain words, sentence case, and
 * buttons that say what happens (DESIGN.md "Words on screen").
 *
 * The plan's own words are kept as they are: "Load the card statement", "Which column is the
 * date?", "Lines to code", "Sure", "One question", "Confirm 42 codes", "Ready to export", "Export
 * for Xero", "Export for MYOB", "Due on the 5th working day", "Missing receipt" and "Load the
 * account list". A line's step comes from the server in words (`status_word`); the maps here are
 * for the filters, which have no line to read them from.
 *
 * This file loads with the Card coding page. The names the menu needs first are in `../names.ts`.
 */
import type {
  CardLayout,
  CardLineStatus,
  CardSkipped,
  CardSpendSign,
} from '@/api/hooks/finance-card'
import type { CardSort, ReceiptFilter, SuggestionFilter } from './address'

export { CARD_CODING, CARD_PURPOSE } from '../names'

const number = (count: number): string => count.toLocaleString('en-AU')

/** "1 line", "42 lines". */
export function linesWords(count: number): string {
  return `${number(count)} ${count === 1 ? 'line' : 'lines'}`
}

/** "1 code", "42 codes". */
function codesWords(count: number): string {
  return `${number(count)} ${count === 1 ? 'code' : 'codes'}`
}

/** "1st", "2nd", "5th", "11th", "22nd". */
export function ordinal(day: number): string {
  const tens = day % 100
  if (tens >= 11 && tens <= 13) return `${String(day)}th`
  const last = day % 10
  return `${String(day)}${last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`
}

export const LAYOUT_WORDS: Readonly<Record<CardLayout, string>> = { xero: 'Xero', myob: 'MYOB' }

// --- The page -------------------------------------------------------------------------------------

export const LOAD_STATEMENT = 'Load the card statement'
export const LOAD_ACCOUNTS = 'Load the account list'
export const VIEW_ONLY =
  'View only. You can look at the lines, the receipts and the exports, but not change them.'
export const LOADING_PAGE = 'Loading Card coding.'
export const PAGE_FAILED = "Card coding couldn't be loaded"
export const LOADING_LINES = 'Loading the card lines.'
export const LINES_FAILED = "The card lines couldn't be loaded"
export const LINES_LABEL = 'Card lines'

export const NO_ACCOUNTS_TITLE = 'Start with the account list.'
export const NO_ACCOUNTS_NEXT =
  'Export the chart of accounts from Xero or MYOB as a CSV file, and load it here. Then load the card statement.'
export const NO_ACCOUNTS_VIEWER =
  'No account list is loaded yet. Someone who codes the card statement loads it first.'
export const NO_STATEMENT_TITLE = 'No card statement yet.'
export const NO_STATEMENT_NEXT =
  "Download the month's statement from the bank as a CSV file, and load it here. Its lines show as soon as it is loaded."
export const NO_STATEMENT_VIEWER =
  'A statement shows here as soon as someone who codes the card statement loads one.'

/** "No statement for November 2026 yet." */
export function noStatementFor(month: string): string {
  return `No statement for ${month} yet.`
}

export const NO_MATCH = 'No lines match.'
export const NO_MATCH_NEXT = 'Change a filter, or show every line of the month.'
export const SHOW_ALL = 'Show all lines'

// --- The month ------------------------------------------------------------------------------------

export const MONTH_LABEL = 'Month'
export const MONTH_BOX = 'The month'
export const MONTH_FAILED = "The month's numbers couldn't be loaded"
export const TO_CODE = 'Lines to code'
export const READY_TO_EXPORT = 'Ready to export'
export const EXPORTED = 'Exported'
export const MISSING_RECEIPTS = 'Missing receipts'
export const MONTH_TOTAL = 'Spent, less refunds'
export const OVERDUE = 'Overdue'
export const CLOSED = 'Closed'
export const CLOSED_NOTE = 'Every line is exported.'

/** "Due on the 5th working day": the plan's words, then the month it falls in. */
export function dueRule(workingDay: number, nextMonth: string): string {
  return `Due on the ${ordinal(workingDay)} working day of ${nextMonth}.`
}

/** "Due Mon 7 Dec". */
export function dueWords(day: string): string {
  return `Due ${day}`
}

/** A count's link, for a screen reader: "Lines to code: 6. Show them." */
export function showThem(name: string, count: number): string {
  return `${name}: ${number(count)}. Show them.`
}

// --- A statement ----------------------------------------------------------------------------------

export const STATEMENTS = 'Statements'
export const SUGGEST = 'Suggest codes'
export const SUGGEST_BUSY = 'Starting…'
export const SUGGEST_HINT_AI =
  'Each line gets the code its merchant got last time. AI suggests the rest: it sees the date, the description and the amount, never a card holder.'
export const SUGGEST_HINT_RULE = 'Each line gets the code its merchant got last time.'
/** After a press, while AI is asked. With AI off nothing says AI is suggesting. */
export const SUGGEST_STARTED = 'Suggesting codes. The lines fill in as they come.'
/** While code's own rule runs and AI isn't asked (AI is off, or today's limit is reached). */
export const SUGGEST_RULE_RUNNING = 'Filling in the code each merchant got last time…'
export const SUGGEST_DONE = 'The suggestions are in.'

/**
 * The toast when a statement's suggestions end, or null for none. Finished: "The suggestions are
 * in." Finished with lines left: the server's own line, which says why (AI is off, today's limit).
 * Failed: nothing, because the statement's row says why and how to ask again.
 */
export function suggestEnded(suggest: { status: string; note: string | null }): string | null {
  if (suggest.status !== 'ready') return null
  return suggest.note?.trim() || SUGGEST_DONE
}
export const SHOW_ITS_LINES = 'Show only its lines'
export const DELETE_STATEMENT = 'Delete'
export const DELETE_TITLE = 'Delete this statement?'
export const DELETE_YES = 'Delete the statement'
export const KEEP = 'Keep it'
export const STATEMENT_DELETED = 'Statement deleted.'
export const DELETE_FAILED = "The statement wasn't deleted"

/** "Delete the November 2026 card statement" for a screen reader. */
export function deleteNamed(label: string): string {
  return `Delete ${label}`
}

export function suggestNamed(label: string): string {
  return `${SUGGEST} for ${label}`
}

/** What deleting takes with it, so the person can say yes knowing. */
export function deleteBody(label: string, lines: number): string {
  return `${label} goes, with its ${linesWords(lines)}, their codes, notes and receipts. This can't be undone. You can load the right file after.`
}

/** "42 lines · loaded 3 Dec 2026 by Pat Sample". */
export function loadedBy(lines: number, day: string, name: string | null): string {
  return `${linesWords(lines)} · loaded ${day}${name ? ` by ${name}` : ''}`
}

/** A filter note: "Only: November 2026 card statement". */
export function onlyStatement(label: string): string {
  return `Only: ${label}`
}

export const ONE_STATEMENT = 'One statement'

// --- The export -----------------------------------------------------------------------------------

export const EXPORT = 'Export'
export const EXPORTS = 'Exports'
export const EXPORT_BUSY = 'Making the file…'
export const EXPORT_NOTE =
  'Exported lines lock, so they are never exported twice. Nothing is sent to the accounts: you import the file.'
export const EXPORT_FAILED = "The month wasn't exported"
export const DOWNLOAD_AGAIN = 'Download again'
export const DOWNLOAD_BUSY = 'Getting the file…'
export const UNDO_EXPORT = 'Undo export'
export const UNDO_EXPORT_TITLE = 'Undo this export?'
export const UNDO_EXPORT_YES = 'Undo the export'
export const UNDO_EXPORT_FAILED = "The export wasn't undone"
export const NOTHING_CODED = 'Nothing is ready to export yet. Code a line first.'

/** "Export for Xero" (the plan's words). */
export function exportFor(layout: CardLayout): string {
  return `${EXPORT} for ${LAYOUT_WORDS[layout]}`
}

/** Under the export buttons while lines are still to code. */
export function leftBehind(count: number): string {
  return count === 1
    ? '1 line is still to code. It stays for a later export.'
    : `${number(count)} lines are still to code. They stay for a later export.`
}

/** Under the export buttons while spends have no receipt: counted, never blocked. */
export function missingStillExport(count: number): string {
  return count === 1
    ? '1 spend has no receipt. It is exported all the same.'
    : `${number(count)} spends have no receipt. They are exported all the same.`
}

export function exportedToast(count: number, layout: CardLayout): string {
  return `${linesWords(count)} exported for ${LAYOUT_WORDS[layout]}. The file is in your downloads.`
}

/** The file was made and couldn't be saved here: it is still there to download. */
export const EXPORT_SAVED_NOT_DOWNLOADED =
  'The export was made, but the file didn’t download. Use Download again.'

/** "For Xero · 42 lines · made 5 Dec 2026 by Pat Sample". */
export function exportLine(
  layout: CardLayout,
  count: number,
  day: string,
  name: string | null,
): string {
  return `For ${LAYOUT_WORDS[layout]} · ${linesWords(count)} · made ${day}${name ? ` by ${name}` : ''}`
}

export function undoExportBody(count: number, layout: CardLayout): string {
  const lines =
    count === 1 ? 'Its 1 line goes back to Coded' : `Its ${number(count)} lines go back to Coded`
  return `${lines} and can change again. If the file is already imported in ${LAYOUT_WORDS[layout]}, take it out there too, or the lines will be there twice.`
}

export function exportUndone(count: number): string {
  return count === 1
    ? 'Export undone. 1 line is Coded again.'
    : `Export undone. ${number(count)} lines are Coded again.`
}

// --- The filters ----------------------------------------------------------------------------------

export const FILTERS = 'Filters'
export const STEP_LABEL = 'Step'
export const EVERY_STEP = 'Every step shows until you pick one.'
export const STATUS_WORDS: Readonly<Record<CardLineStatus, string>> = {
  to_code: 'To code',
  coded: 'Coded',
  exported: 'Exported',
}
export const SUGGESTION_LABEL = 'Suggestion'
export const ANY_SUGGESTION = 'Any or none'
export const SUGGESTION_WORDS: Readonly<Record<SuggestionFilter, string>> = {
  sure: 'Sure',
  question: 'One question',
  none: 'No suggestion',
}
export const ACCOUNT_LABEL = 'Account'
export const ANY_ACCOUNT = 'Every account'
export const HOLDER_LABEL = 'Card holder'
export const EVERYONE = 'Every card holder'
export const RECEIPT_LABEL = 'Receipt'
export const ANY_RECEIPT = 'With or without'
export const RECEIPT_WORDS: Readonly<Record<ReceiptFilter, string>> = {
  missing: 'Missing receipt',
  attached: 'Receipt attached',
}
export const SEARCH_LABEL = 'Find in the description'
export const SEARCH_HINT = 'A shop or a word'
export const ORDER_LABEL = 'Order'
export const ORDER_WORDS: Readonly<Record<CardSort, string>> = {
  oldest: 'Oldest first',
  newest: 'Newest first',
  biggest: 'Biggest first',
}
export const REMOVE_FILTER = 'Remove this filter'

// --- The list -------------------------------------------------------------------------------------

export const PICK_ALL = 'Pick every line on this page that can change'
export const UNDO = 'Undo'
export const REFUND = 'Refund'
export const MISSING_RECEIPT = 'Missing receipt'
export const HAS_RECEIPT = 'Receipt attached'
export const LOCKED = 'Locked'
export const NO_SUGGESTION = 'No suggestion yet.'
export const PICK_CODE = 'Pick a code'
export const ACCEPT = 'Accept'
export const SUGGESTED = 'Suggested'
export const BY_RULE = 'Same merchant as before'
export const BY_AI = 'Suggested by AI'
export const QUESTION_BY_AI = 'AI asks'
export const NO_CARD_HOLDER = 'No card holder'

/** The list's totals: "12 lines match", with the amount beside it. */
export function matchWords(count: number): string {
  return count === 1 ? '1 line matches' : `${linesWords(count)} match`
}

export function pickedWords(count: number): string {
  return `${number(count)} picked`
}

/** A row's tick box, for a screen reader: "Pick SAMPLE TAXI MELBOURNE, 3 Nov". */
export function pickOne(description: string, day: string): string {
  return `Pick ${description}, ${day}`
}

/** "Confirm 42 codes" (the plan's words), "Confirm 1 code". */
export function confirmWords(count: number): string {
  return `Confirm ${codesWords(count)}`
}

/** Under "Confirm 200 codes" when more are sure than one go takes. */
export function confirmMore(all: number, max: number): string {
  return `${number(all)} lines have a sure code. One go takes ${number(max)}, so press it again for the rest.`
}

export function uncodeWords(count: number): string {
  return count === 1 ? 'Take 1 line back to To code' : `Take ${number(count)} lines back to To code`
}

export const UNCODE_ONE = 'Back to To code'

export function confirmedToast(count: number): string {
  return `${codesWords(count)} confirmed.`
}

export function uncodedToast(count: number): string {
  return count === 1 ? '1 line is To code again.' : `${number(count)} lines are To code again.`
}

/** "Coded to Travel." */
export function codedToast(account: string): string {
  return `Coded to ${account}.`
}

/** A row's Accept, for a screen reader: "Accept Travel for SAMPLE TAXI MELBOURNE". */
export function acceptFor(account: string, description: string): string {
  return `${ACCEPT} ${account} for ${description}`
}

/** An answer's button, for a screen reader: "Code SAMPLE CAFE to Client meals". */
export function answerFor(account: string, description: string): string {
  return `Code ${description} to ${account}`
}

export function pickCodeFor(description: string): string {
  return `${PICK_CODE} for ${description}`
}

export const NOT_CHANGED = 'Nothing was changed'
export const SKIPPED_CLOSE = 'Hide this'
export const A_LINE = 'A line'

/** Over the lines a batch left as they were: "2 lines were left as they were". */
export function skippedTitle(count: number): string {
  return count === 1 ? '1 line was left as it was' : `${linesWords(count)} were left as they were`
}

/** Why a batch left a line as it was, in plain words. The server's own sentence is the fallback. */
export const SKIP_WORDS: Readonly<Record<CardSkipped['reason'], string>> = {
  not_found: "It isn't there any more.",
  changed: 'Someone else changed it just now. Look at it again, then decide.',
  already_coded: 'It was coded already.',
  exported: 'It was exported already, so it is locked. Undo the export to change it.',
  not_sure: 'It has no sure suggestion to confirm. Pick its account.',
  account_off: 'Its suggested account was switched off. Pick another account.',
  not_coded: "It isn't coded.",
}

export function skipWords(skipped: Pick<CardSkipped, 'reason' | 'detail'>): string {
  return Object.hasOwn(SKIP_WORDS, skipped.reason)
    ? SKIP_WORDS[skipped.reason]
    : skipped.detail.trim() || 'It was left as it was.'
}

// --- One line -------------------------------------------------------------------------------------

export const LINE_TITLE = 'Card line'
export const LOADING_LINE = 'Loading the line.'
export const LINE_FAILED = "This line couldn't be loaded"
export const LINE_GONE_TITLE = "That line isn't there any more"
export const LINE_GONE_NEXT = 'Its statement may have been deleted. Close this and pick another.'
export const DAY_FACT = 'Day'
export const HOLDER_FACT = 'Card holder'
export const STATEMENT_FACT = 'Statement month'
export const CODED_BY = 'Coded by'
export const ACCOUNT_FACT = 'Account'
export const CHANGE_CODE = 'Change the code'
export const ACCOUNT_SEARCH = 'Find an account by its code or name'
export const ACCOUNT_NONE_FOUND = 'No account matches.'
export const ACCOUNTS_LOADING = 'Loading the accounts.'
export const ACCOUNTS_FAILED = "The accounts couldn't be loaded. Try again."
export const ACCOUNT_OFF = 'switched off'
export const PICK_ANOTHER = 'Pick another code'

/** Under the picker's first 50 matches: "120 more match. Type more to narrow them." */
export function moreAccounts(count: number): string {
  return `${number(count)} more match. Type more to narrow them.`
}
export const NOT_CODED = 'Not coded yet.'
export const NOTE_LABEL = 'Note'
export const NOTE_HINT = 'Optional. Anything the books should say about this line.'
export const SAVE_NOTE = 'Save the note'
/** Over Save and Cancel, when the box opened on words typed before and not saved. */
export const NOTE_NOT_SAVED = "This note isn't saved yet."
export const SAVING = 'Saving…'
export const NOTE_SAVED = 'Note saved.'
export const NOTE_REMOVED = 'Note removed.'
export const CANCEL = 'Cancel'
export const RECEIPT = 'Receipt'
export const NO_RECEIPT = 'No receipt.'
export const NO_RECEIPT_NEEDED = 'A refund needs no receipt.'
export const ADD_RECEIPT = 'Add a receipt'
export const SWAP_RECEIPT = 'Swap the receipt'
export const REMOVE_RECEIPT = 'Remove the receipt'
export const REMOVE_RECEIPT_TITLE = 'Remove the receipt?'
export const REMOVE_RECEIPT_BODY = 'The file is deleted. A spend then shows "Missing receipt".'
export const RECEIPT_HINT = 'A photo or a PDF, 2 MB at most. A big photo is made smaller for you.'
export const RECEIPT_READING = 'Getting the receipt ready.'
export const RECEIPT_SAVED = 'Receipt saved.'
export const RECEIPT_REMOVED = 'Receipt removed.'
export const RECEIPT_FAILED = "The receipt wasn't saved"
export const OPEN_RECEIPT = 'Open the receipt'
export const OPEN_RECEIPT_PDF = 'Open the receipt (PDF)'
export const RECEIPT_ALT = 'The receipt'
export const NEW_TAB = '(opens in a new tab)'
export const LINE_NOT_SAVED = "The line wasn't saved"
export const GOT_IT = 'Got it'

/** A line someone else changed first (409 `line_changed`): it was read again, and says so. */
export const LINE_CHANGED_TITLE = 'Someone else changed this line'
export const LINE_CHANGED =
  'Your change was not saved. The line now shows their change. Check it, then make yours again.'
/** A line an export took meanwhile (409 `line_exported`). */
export const LINE_EXPORTED_TITLE = 'This line was exported'
export const LINE_EXPORTED =
  'It is locked, so your change was not saved. Undo the export to change it.'
export const EXPORTED_LOCK =
  'This line was exported, so its code and its note are locked. Undo the export to change them. A receipt can still be added.'

/** "Pat Sample on 3 Dec 2026". */
export function byOn(name: string | null, day: string | null): string {
  const who = name ?? 'Someone who has left'
  return day ? `${who} on ${day}` : who
}

/** "6-1200 Travel": an account as a person reads it. */
export function accountWords(account: { code: string; name: string }): string {
  return account.name === account.code ? account.code : `${account.code} ${account.name}`
}

// --- Loading a file -------------------------------------------------------------------------------

export const PICK_FILE = 'The CSV file'
export const STATEMENT_LEAD =
  "The bank's CSV file of the month's card spends. You see what it would load before anything is saved. The file itself is never kept, and a card number keeps only its last 4 digits."
export const ACCOUNTS_LEAD =
  'The chart of accounts as Xero or MYOB exports it, as a CSV file. You see what it would change before anything is saved.'
export const FILE_NOT_CSV =
  "That file isn't a CSV file. In the bank's site, download the statement as CSV, then pick that."
export const ACCOUNTS_NOT_CSV =
  "That file isn't a CSV file. Export the chart of accounts as CSV, then pick that."
export const STATEMENT_FILE_HELP = 'A CSV file from the bank, 5 MB at most.'
export const ACCOUNTS_FILE_HELP = 'A CSV file from Xero or MYOB, 1 MB at most.'
export const FILE_EMPTY = 'That file is empty. Pick another one.'
export const READING_FILE = 'Checking the file.'
export const CHOOSE_ANOTHER = 'Pick another file'
export const CHECK_AGAIN = 'Check again'
export const CHANGED_SINCE = 'You changed something. Check again to see what would load.'
export const WHICH_COLUMNS = 'Which column is which?'
export const COLUMNS_REMEMBERED =
  "These are the columns picked last time for this bank's file. Change one if it is wrong."
export const COLUMNS_GUESSED = "A guess from the file's column names. Change one if it is wrong."
export const COLUMNS_NEEDED = 'Pick the date, the description and the amount to go on.'
export const NO_HEADER =
  'This file has no row of column names, so its columns are numbered from the left.'
export const NO_COLUMN = 'Not in this file'
export const PICK_COLUMN = 'Pick a column'
export const COLUMN_QUESTIONS = {
  date: 'Which column is the date?',
  description: 'Which column is the description?',
  amount: 'Which column is the amount?',
  card_holder: 'Which column is the card holder?',
} as const
export const COLUMN_NEEDED = {
  date: 'Pick the column with the date.',
  description: 'Pick the column with the description.',
  amount: 'Pick the column with the amount.',
} as const
export const COLUMN_TWICE = 'This column is picked twice. Each one can be used once.'
export const SPENDS_LABEL = 'How does this file write a spend?'
export const SPENDS_WORDS: Readonly<Record<CardSpendSign, string>> = {
  positive: 'Above zero, like 27.40',
  negative: 'Below zero, like -27.40',
}
export const STATEMENT_MONTH = 'Statement month'
export const STATEMENT_MONTH_HINT = 'The month the statement is for. Its export is due the month after.'
export const STATEMENT_MONTH_BAD = 'Pick the month the statement is for.'

/** A month after this one, with this month's name ("December 2026"): the server's own words. */
export function monthNotStarted(thisMonth: string): string {
  return `A statement's month can't be after this month, ${thisMonth}. Pick this month or an earlier one.`
}
export const STATEMENT_NAME = 'Name'
export const STATEMENT_NAME_HINT = 'Optional. Left empty, it is named after its month.'
export const FIRST_ROWS = 'The first lines, as they would load'
export const RAW_ROWS = 'The first rows, as the file has them'
export const ROWS_NOT_READ = "Rows that can't be read"
export const WILL_LOAD = 'New'
export const ALREADY_THERE = 'Loaded already'
export const SAMPLE_HEADS = {
  row: 'Row',
  day: 'Day',
  description: 'Description',
  holder: 'Card holder',
  amount: 'Amount',
  state: 'This load',
} as const
export const NOTHING_TO_LOAD = 'Nothing new to load: every line of this file is loaded already.'
export const NOTHING_READABLE = 'No line of this file can be read. Check which column is which.'
export const STATEMENT_NOT_LOADED = "The statement wasn't loaded"
export const ACCOUNTS_NOT_LOADED = "The account list wasn't loaded"
export const FILE_NOT_READ = "The file couldn't be checked"

/** "Row 14". */
export function rowWords(row: number): string {
  return `Row ${number(row)}`
}

export function andMore(count: number): string {
  return count === 1 ? "1 more row isn't shown." : `${number(count)} more rows aren't shown.`
}

/** "The file is 6.2 MB. A card statement can be 5 MB at most. Split it and load each part." */
export function fileTooBig(size: string, max: string, kind: 'statement' | 'accounts'): string {
  return kind === 'statement'
    ? `That file is ${size}. A card statement can be ${max} at most. Split it and load each part.`
    : `That file is ${size}. An account list can be ${max} at most.`
}

/** What the statement file would do: "42 lines would load for November 2026. …" */
export function previewWords(preview: {
  ready: number
  already_loaded: number
  problems_total: number
  month_label: string | null
}): string {
  const parts = [
    preview.ready === 0
      ? 'No new line would load.'
      : `${linesWords(preview.ready)} would load${preview.month_label ? ` for ${preview.month_label}` : ''}.`,
  ]
  if (preview.already_loaded > 0) {
    parts.push(
      preview.already_loaded === 1
        ? '1 is loaded already and is skipped.'
        : `${number(preview.already_loaded)} are loaded already and are skipped.`,
    )
  }
  if (preview.problems_total > 0) {
    parts.push(
      preview.problems_total === 1
        ? "1 row can't be read."
        : `${number(preview.problems_total)} rows can't be read.`,
    )
  }
  return parts.join(' ')
}

/** The sheet's one Navy button: "Load 42 lines". */
export function loadLines(count: number): string {
  return `Load ${linesWords(count)}`
}

/** After a load: what came in, what got a code by itself, and whether AI is asked for the rest. */
export function loadedToast(done: {
  loaded: number
  already_loaded: number
  suggested_by_rule: number
  ai_started: boolean
}): string {
  const parts = [`${linesWords(done.loaded)} loaded.`]
  if (done.already_loaded > 0) {
    parts.push(
      done.already_loaded === 1
        ? '1 was loaded already.'
        : `${number(done.already_loaded)} were loaded already.`,
    )
  }
  if (done.suggested_by_rule > 0) {
    parts.push(
      done.suggested_by_rule === 1
        ? '1 got the code its merchant had last time.'
        : `${number(done.suggested_by_rule)} got the code their merchant had last time.`,
    )
  }
  if (done.ai_started) parts.push('AI is suggesting codes for the rest.')
  return parts.join(' ')
}

const accountsOf = (count: number): string =>
  `${number(count)} ${count === 1 ? 'account' : 'accounts'}`

/** What the account list file would do. */
export function accountsPreviewWords(preview: {
  layout: 'xero' | 'myob' | 'other'
  rows: number
  new: number
  changed: number
  unchanged: number
  switched_off: number
  problems_total: number
}): string {
  const from =
    preview.layout === 'other' ? 'A list' : `${LAYOUT_WORDS[preview.layout]}'s list`
  const parts = [`${from} of ${accountsOf(preview.rows - preview.problems_total)}.`]
  parts.push(`${number(preview.new)} new, ${number(preview.changed)} changed, ${number(preview.unchanged)} the same.`)
  if (preview.switched_off > 0) {
    parts.push(
      preview.switched_off === 1
        ? "1 account that can be picked today isn't in the file: it is switched off, and lines coded to it keep it."
        : `${number(preview.switched_off)} accounts that can be picked today aren't in the file: they are switched off, and lines coded to them keep them.`,
    )
  }
  if (preview.problems_total > 0) {
    parts.push(
      preview.problems_total === 1
        ? "1 row can't be read."
        : `${number(preview.problems_total)} rows can't be read.`,
    )
  }
  return parts.join(' ')
}

export function loadAccounts(count: number): string {
  return `Load ${accountsOf(count)}`
}

export function accountsLoadedToast(done: { active_total: number }): string {
  return `Account list loaded. ${accountsOf(done.active_total)} can be picked.`
}

export const ACCOUNTS_SAMPLE = 'The first accounts, as they would be'
export const ACCOUNT_HEADS = { code: 'Code', name: 'Name', kind: 'Kind' } as const
export const NO_ACCOUNT_CHANGE = 'Nothing would change: the account list is the same as this file.'
export const NO_ACCOUNT_READ = 'No account in this file can be read.'

// --- Home and Ctrl+K ------------------------------------------------------------------------------

export const LOAD_A_STATEMENT = 'Load a card statement'
export const LOAD_KEYWORDS = [
  'finance',
  'card coding',
  'credit card',
  'statement',
  'csv',
  'bank',
  'xero',
  'myob',
]

/** Home's line: "November 2026: 6 card lines to code", "November 2026: 4 card lines to export". */
export function homeCardLine(month: string, toCode: number, coded: number): string {
  if (toCode > 0) {
    return `${month}: ${number(toCode)} card ${toCode === 1 ? 'line' : 'lines'} to code`
  }
  return `${month}: ${number(coded)} card ${coded === 1 ? 'line' : 'lines'} to export`
}
