/**
 * The words of the Ops page (PLAN-V35 T4-3, "Words on screen": Jobs, Add a job, the five stages,
 * On time, Late, Over budget, Variations waiting, This week). One file, so a word is written once
 * and the tests read the same ones. Plain words, sentence case, no setting or file names.
 *
 * Dates here are days in Melbourne (`YYYY-MM-DD`), as the server sends them, written as dates.
 */
import { formatDate, formatShortDate, pluralise } from '@/lib/format'
import type { JobChange, JobRow, JobStage } from '@/api/hooks/ops'

export { ADD_A_JOB, JOBS, OPS_NAME } from '../names'

export const JOBS_DESCRIPTION =
  'Every fit-out after its deal is won: where it stands, when it hands over and what it has spent.'

// --- States ---------------------------------------------------------------------------------------
export const LOADING_JOBS = 'Loading the jobs.'
export const LOADING_JOB = 'Loading the job.'
export const JOBS_FAILED = "The jobs couldn't be loaded."
export const JOB_FAILED = "The job couldn't be loaded."
export const WEEK_FAILED = "This week's list couldn't be loaded. The jobs below are complete."
export const NO_JOBS = 'No jobs yet.'
export const NO_JOBS_NEXT =
  "A job starts when its deal is won. You can also add one by hand, or load the old tool's jobs from a file."
export const NO_JOBS_NEXT_READ = 'A job shows here once its deal is won.'
export const NO_MATCH = 'No jobs match.'
export const NO_MATCH_NEXT = 'Clear the filters to see every job.'
export const CLEAR_FILTERS = 'Clear filters'
export const JOB_GONE = "We can't find that job."
export const JOB_GONE_NEXT = 'It may have been deleted. Close this and pick a job from the list.'
export const READ_ONLY = 'You can look at jobs, but not change them.'

// --- The list -------------------------------------------------------------------------------------
export const HEADS = {
  job: 'Job',
  manager: 'Project manager',
  stage: 'Stage',
  handover: 'Handover',
  money: 'Spent of budget',
  variations: 'Variations',
} as const

export const ON_TIME = 'On time'
export const LATE = 'Late'
export const OVER_BUDGET = 'Over budget'
export const VARIATIONS_WAITING = 'Variations waiting'
export const NO_MANAGER = 'Nobody yet'
export const NO_SITE = 'No site address yet'
export const NO_DATE = 'No date yet'
export const NO_BUDGET = 'No budget yet'
export const NONE_WAITING = 'None waiting'
export const DELETED = 'Deleted'
export const DONE = 'Done'
const HANDED_OVER_WORD = 'Handed over'

/** "Late 5 days", "Late 1 day", or "Late" when the days aren't known. */
export function lateWords(days: number): string {
  return days > 0 ? `${LATE} ${pluralise(days, 'day')}` : LATE
}

/** "60% done", under a row's stage. */
export function doneWords(percent: number): string {
  return `${String(percent)}% done`
}

/** "of A$1,250,000": what a job's spending is held against. */
export function ofBudget(budget: string): string {
  return `of ${budget}`
}

/** "2 waiting" for a row's variations. */
export function waitingWords(count: number): string {
  return `${String(count)} waiting`
}

/** "Showing 1 to 50 of 132 jobs" is the pager's; this is the count a screen reader hears. */
export function countWords(total: number): string {
  return total === 0 ? 'No jobs.' : `${pluralise(total, 'job')}.`
}

/** A short day: "10 Dec", with the year only when it isn't this year. */
export function shortDay(day: string | null | undefined, today?: string): string {
  return day ? formatShortDate(day, today) : NO_DATE
}

/** A full day: "10 Dec 2026". */
export function fullDay(day: string | null | undefined): string {
  return day ? formatDate(day) : NO_DATE
}

/**
 * What a row says about its handover, under the day: "Handed over" for a Done job, "Agreed 4 Dec"
 * when the expected day has moved from the agreed one, else nothing more.
 */
export function handoverNote(job: JobRow, today?: string): string | null {
  if (job.handed_over_on) return HANDED_OVER_WORD
  if (
    job.expected_handover &&
    job.agreed_handover &&
    job.expected_handover !== job.agreed_handover
  ) {
    return `Agreed ${shortDay(job.agreed_handover, today)}`
  }
  return null
}

// --- Filters --------------------------------------------------------------------------------------
export const FILTER_LABEL = 'Filter the jobs'
export const SEARCH_LABEL = 'Search jobs by client, site or deal'
export const SEARCH_PLACEHOLDER = 'Client, site or deal'
export const OPEN_LABEL = 'Open or done'
export const OPEN_WORDS = { all: 'All', open: 'Open', done: DONE } as const
export const FLAGS_LABEL = 'Only jobs that are'
export const STAGE_FILTER = 'Stage'
export const MANAGER_FILTER = 'Project manager'
export const ANY_MANAGER = 'Any project manager'
export const UNASSIGNED = 'No project manager yet'
export const ORDER_LABEL = 'Order'
export const SORT_WORDS = {
  handover: 'Soonest handover',
  newest: 'Newest first',
  client: 'Client A to Z',
  stage: 'By stage',
} as const
export const SHOW_DELETED = 'Show deleted'
export const SHOW_ALL_JOBS = 'Show all jobs'

/** The filters an address can carry that have no control of their own, each as one sentence. */
export function extraFilterWords(extra: {
  handoverFrom: string | null
  handoverTo: string | null
  company: boolean
  withinBudget: boolean
  noneWaiting: boolean
}): string[] {
  const said: string[] = []
  const { handoverFrom: from, handoverTo: to } = extra
  if (from && to) said.push(`Only jobs with a handover from ${fullDay(from)} to ${fullDay(to)}.`)
  else if (from) said.push(`Only jobs with a handover on or after ${fullDay(from)}.`)
  else if (to) said.push(`Only jobs with a handover on or before ${fullDay(to)}.`)
  if (extra.company) said.push("Only one client's jobs.")
  if (extra.withinBudget) said.push('Only jobs within budget.')
  if (extra.noneWaiting) said.push('Only jobs with no variation waiting.')
  return said
}

// --- This week ------------------------------------------------------------------------------------
export const THIS_WEEK = 'This week'
export const HANDOVERS_DUE = 'Handovers due'
export const LATE_JOBS = 'Late jobs'
export const NO_HANDOVERS = 'No handovers in the next 7 days.'
export const NO_LATE_JOBS = 'No job is late.'
export const NO_VARIATIONS = 'No variation is waiting.'
export const WEEK_CLEAR =
  'Nothing is due in the next 7 days, no job is late and no variation waits.'

export function seeAll(total: number): string {
  return `See all ${String(total)}`
}

// --- A job's panel --------------------------------------------------------------------------------
export const JOB_PANEL = 'Job'
export const CLOSE = 'Close'
export const STAGE = 'Stage'
export const MOVE_STAGE = 'Move to another stage'
export const DATES = 'Dates'
export const MONEY = 'Money'
export const DETAILS = 'Details'
export const START = 'Start'
export const AGREED_HANDOVER = 'Agreed handover'
export const EXPECTED_HANDOVER = 'Expected handover'
export const HANDED_OVER = 'Handed over'
export const BUDGET = 'Budget'
export const BUDGET_WITH_VARIATIONS = 'Budget with approved variations'
export const APPROVED_VARIATIONS = 'Approved variations'
export const SPENT = 'Spent so far'
export const WORK_DONE = 'Work done'
export const PROJECT_MANAGER = 'Project manager'
export const SITE = 'Site address'
export const CLIENT = 'Client'
export const DEAL = 'Deal'
export const NOTE = 'Note'
export const NO_NOTE = 'No note yet.'
export const VARIATIONS = 'Variations'
export const HISTORY = 'History'
export const NO_HISTORY = 'Nothing has changed yet.'
export const EDIT = 'Edit'
export const SAVE = 'Save'
export const SAVING = 'Saving…'
export const CANCEL = 'Cancel'
export const DELETE_JOB = 'Delete the job'
export const RESTORE_JOB = 'Restore the job'
export const UNDO = 'Undo'
export const JOB_DELETED = 'Job deleted.'
export const JOB_RESTORED = 'Job restored.'
export const DELETED_NOTE = 'This job is deleted. It shows in no list, report or Today.'
export const DELETE = 'Delete'
export const DISMISS = 'Got it'
export const DELETE_ASK_TITLE = 'Delete this job?'
export const DELETE_ASK =
  'It leaves the Jobs list, Reporting and Today. Only an Admin can bring it back.'
export const SOURCE_WORDS: Readonly<Record<JobRow['source'], string>> = {
  deal: 'From a won deal',
  hand: 'Added by hand',
  csv: "Loaded from the old tool's file",
}

/** "Move to On site": the panel's main button, the next stage in order. */
export function moveTo(label: string): string {
  return `Move to ${label}`
}

/** "Moved to On site." */
export function movedTo(label: string): string {
  return `Moved to ${label}.`
}

export const HANDED_OVER_ON = 'Handed over on'
export const HANDED_OVER_HELP = 'Moving to Done sets the work to 100% done.'
export const NOT_AFTER_TODAY = "This day can't be after today."
export const DAY_NEEDED = 'Pick a day.'

/** Someone else saved a change first (409 `job_changed`): what happened, then what to do. */
export const CHANGED_TITLE = 'Someone else changed this job'
export const CHANGED_NEXT =
  'Your change was not saved. The job now shows their change. Check it, then make yours again.'

export const SAVED = 'Saved.'
export const NOTHING_CHANGED = 'Nothing was changed.'
export const UNDONE = 'Undone.'
export const NOT_UNDONE = 'The move was not undone. The job now shows their change.'
export const MOVE_TO_DONE_TITLE = 'Move to Done'
export const STAGE_PLACEHOLDER = 'Pick a stage'
export const CLIENT_NAME = "Client's name"
export const NAME_NEEDED = "Type the client's name."
export const NOBODY_YET = 'Nobody yet'
export const BUDGET_HELP = 'Before variations. Like 1,250,000 or 1.25m.'
export const SPENT_HELP = 'Everything spent so far, like 980,000.'
export const WORK_DONE_HELP = 'A whole number from 0 to 100.'
export const PERCENT_NEEDED = 'Type how much of the work is done, from 0 to 100.'
export const SPENT_NEEDED = 'Type what has been spent. Type 0 for nothing yet.'

/** "80% of the budget", beside what has been spent. */
export function shareWords(share: number): string {
  return `${String(share)}% of the budget`
}

/** "Edit dates", for a screen reader: each section's Edit says what it edits. */
export function editWords(section: string): string {
  return `${EDIT} ${section.toLowerCase()}`
}

/** A history line, with who and when: "Stage: Ordering to On site". */
export function historyBy(change: JobChange): string {
  return change.by?.name ?? 'Contour'
}

// --- Variations -----------------------------------------------------------------------------------
export const ADD_VARIATION = 'Add a variation'
export const NO_VARIATIONS_YET = 'No variations yet.'
export const DESCRIPTION = 'What changes'
export const AMOUNT = 'Amount'
export const AMOUNT_HELP = 'Type a minus for a credit, like -5,000.'
export const SENT_ON = 'Sent to the client on'
export const APPROVE = 'Approved'
export const DECLINE = 'Declined'
export const BACK_TO_WAITING = 'Back to waiting'
export const CREDIT = 'credit'
export const EDIT_VARIATION = 'Edit the variation'
export const SAVE_VARIATION = 'Add the variation'
export const SENT_NEEDED = 'Pick the day it was sent.'
export const DESCRIPTION_NEEDED = 'Say what changes.'

/** "Sent 20 Nov 2026" or, once decided, "Sent 20 Nov 2026, decided 1 Dec 2026". */
export function sentWords(sentOn: string, decidedOn: string | null): string {
  const sent = `Sent ${fullDay(sentOn)}`
  return decidedOn ? `${sent}, decided ${fullDay(decidedOn)}` : sent
}
export const AMOUNT_NEEDED = 'Type the amount.'

/** "Waiting 14 days", "Waiting since today". */
export function waitingDays(days: number | null): string {
  if (days === null) return 'Waiting'
  return days <= 0 ? 'Waiting since today' : `Waiting ${pluralise(days, 'day')}`
}

/** "Marked approved." after a decision, for the toast. */
export function decidedWords(status: 'approved' | 'declined' | 'waiting'): string {
  if (status === 'approved') return 'Variation approved.'
  if (status === 'declined') return 'Variation declined.'
  return 'Variation back to waiting.'
}

// --- Add a job ------------------------------------------------------------------------------------
export const ADD_JOB_TITLE = 'Add a job'
export const ADD_JOB_LEAD =
  'For a fit-out with no won deal in HubSpot. A won deal makes its own job.'
export const CLIENT_LABEL = 'Client'
export const CLIENT_HELP = 'Pick the company from HubSpot, or type a name that is not there.'
export const CLIENT_PLACEHOLDER = 'Search HubSpot, or type a name'
export const CLIENT_NEEDED = "Pick the client, or type the client's name."
export const SEARCHING_CLIENTS = 'Searching HubSpot…'
export const NO_CLIENTS = 'No company in HubSpot has that name.'
export const CLIENTS_FAILED =
  "HubSpot's companies couldn't be searched. You can still type the name."
export const ADD_JOB_SAVE = 'Add the job'
export const JOB_ADDED = 'Job added.'
export const FROM_HUBSPOT = 'From HubSpot'
export const CHANGE_CLIENT = 'Change'
export const MATCHES = 'Companies in HubSpot'
export const TYPED_NOTE = 'No company picked: the job keeps the name as typed.'
export const STAGE_LABEL = 'Stage'

/** 'Pick the company, or keep "Northwind Fitouts" as typed.' */
export function pickOrKeep(name: string): string {
  return `Pick the company, or keep "${name}" as typed.`
}

export const STAGE_ORDER: readonly JobStage[] = [
  'design_approvals',
  'ordering',
  'on_site',
  'handover',
  'done',
]

/** The stages' words, until the server's own list arrives (they are the plan's, word for word). */
export const STAGE_WORDS: Readonly<Record<JobStage, string>> = {
  design_approvals: 'Design and approvals',
  ordering: 'Ordering',
  on_site: 'On site',
  handover: 'Handover',
  done: DONE,
}

// --- The old tool's file --------------------------------------------------------------------------
export const LOAD_FILE = "Load the old tool's jobs"
export const LOAD_FILE_TITLE = "Load the old tool's jobs"
export const LOAD_FILE_LEAD =
  'Pick the CSV file exported from the old tool. You see what it would load before anything is saved.'
export const PICK_FILE = 'The CSV file'
export const FILE_HELP = 'A CSV file of at most 2 MB, with the column names in its first row.'
export const FILE_TOO_BIG = 'That file is bigger than 2 MB. Export fewer jobs, or split the file.'
export const FILE_NOT_CSV = 'That is not a CSV file. Export the jobs as CSV, then pick that file.'
export const READING_FILE = 'Reading the file.'
export const WHICH_COLUMNS = 'Which column is which?'
export const COLUMNS_REMEMBERED = 'These are the columns you picked for this file last time.'
export const COLUMNS_GUESSED = 'We matched the columns by their names. Check them.'
export const NO_COLUMN = 'Not in the file'
export const CLIENT_COLUMN_NEEDED = 'Pick the column that holds the client.'
export const CHECK_AGAIN = 'Check again'
export const COLUMNS_CHANGED =
  'You changed a column. Check the file again to see what it would load.'
export const LOADING_FILE = 'Loading the jobs.'
export const FILE_FAILED = "The file couldn't be checked."
export const DONE_CLOSE = 'Close'
export const SAMPLE_HEADS = {
  row: 'Row',
  client: 'Client',
  site: 'Site address',
  stage: 'Stage',
  state: 'What happens',
} as const
export const CHOOSE_ANOTHER = 'Pick another file'
export const NOTHING_TO_LOAD = 'There is nothing new to load from this file.'
export const ROWS_NOT_READ = "Rows that can't be loaded"
export const FIRST_ROWS = 'The first rows, as they would load'
export const ALREADY_THERE = 'Already loaded'
export const WILL_LOAD = 'New'

export const CSV_FIELD_WORDS: Readonly<Record<string, string>> = {
  client: 'Client',
  site: 'Site address',
  stage: 'Stage',
  manager: 'Project manager',
  start_on: 'Start',
  agreed_handover: 'Agreed handover',
  expected_handover: 'Expected handover',
  budget: 'Budget',
  spent: 'Spent so far',
  percent_done: 'Work done',
  note: 'Note',
}

export const CSV_FIELDS = Object.keys(CSV_FIELD_WORDS)

/** "Load 12 jobs". */
export function loadJobs(count: number): string {
  return `Load ${pluralise(count, 'job')}`
}

/** What the file would do: "12 rows would load as new jobs. 3 are loaded already. 2 can't be read." */
export function previewWords(preview: {
  rows: number
  ready: number
  already_loaded: number
  problems_total: number
}): string {
  const said = [
    `The file has ${pluralise(preview.rows, 'row')}.`,
    `${pluralise(preview.ready, 'row')} would load as ${preview.ready === 1 ? 'a new job' : 'new jobs'}.`,
  ]
  if (preview.already_loaded > 0) {
    said.push(
      `${String(preview.already_loaded)} ${preview.already_loaded === 1 ? 'is' : 'are'} loaded already.`,
    )
  }
  if (preview.problems_total > 0) {
    said.push(`${String(preview.problems_total)} can't be read.`)
  }
  return said.join(' ')
}

/** After the load: "12 jobs loaded. 3 were there already. 2 rows couldn't be read." */
export function loadedWords(done: {
  loaded: number
  already_loaded: number
  problems_total: number
}): string {
  const said = [`${pluralise(done.loaded, 'job')} loaded.`]
  if (done.already_loaded > 0) {
    said.push(
      `${String(done.already_loaded)} ${done.already_loaded === 1 ? 'was' : 'were'} there already.`,
    )
  }
  if (done.problems_total > 0) {
    said.push(`${pluralise(done.problems_total, 'row')} couldn't be read.`)
  }
  return said.join(' ')
}

/** "Row 14" */
export function rowWords(row: number): string {
  return `Row ${String(row)}`
}

/** "And 12 more." */
export function andMore(count: number): string {
  return `And ${String(count)} more.`
}

// --- On the other tabs' pages (PLAN-V35 T4-4, `../job-lines.tsx`) ---------------------------------

/** Before a won deal's job, on the deal's page: "Job in Ops: On site. Handover due ..." */
export const JOB_IN_OPS = 'Job in Ops'

/** Under `JOBS_FAILED` on a company's page (PLAN-V40 T4-5): it asks for the jobs again. */
export const TRY_AGAIN = 'Try again'

/** A company's page lists 20 jobs at most: "See 3 more in Ops" */
export function moreJobsInOps(count: number): string {
  return `See ${String(count)} more in Ops`
}
