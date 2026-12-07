/**
 * Part 1's words (PLAN-V34 "Words on screen", Reset and Delete; choices 4, 9 and 11): the
 * buttons, the two boxes, the toasts and the labels. The screens take their words from here, and
 * `words.test.ts` checks them against the plan, word for word.
 *
 * The numbers come from the backend: the boxes' from a preview, the toasts' from the answer.
 */
import type {
  LeadsDeleted,
  LeadsRestored,
  ResetBack,
  ResetDone,
  ResetPreview,
  RunDeletePreview,
  RunsDeleted,
  RunsRestored,
} from '@/api/hooks/reset-delete'
import { formatNumber, formatShortDate, pluralise } from '@/lib/format'
import { formatMoney } from '@/lib/money'

// --- The buttons and labels ---------------------------------------------------------------------

export const RESET_RUN = 'Reset run'
export const DELETE = 'Delete'
export const DELETE_RUN = 'Delete run'
export const RESTORE = 'Restore'
export const CANCEL = 'Cancel'
export const UNDO = 'Undo'
export const CLEAR = 'Clear'
export const SHOW_DELETED = 'Show deleted'
export const SHOW_RESET_LEADS = 'Show reset leads'
export const DELETED = 'Deleted'
export const TEST_SPEND = 'Test spend'
/** A test leads' badge on Results: a reset run's lead, apart from the test set's. */
export const RESET_LEAD = 'Reset'
/** The test set's leads' badge on Results. */
export const TEST_SET_LEAD = 'Test set'

/** "Reset run" for one ticked run, "Reset 3 runs" for more, and "Reset runs" before any. */
export function resetRunsWords(count: number): string {
  if (count === 1) return RESET_RUN
  return count === 0 ? 'Reset runs' : `Reset ${pluralise(count, 'run')}`
}

/** The runs' Delete box's button: "Delete run", or "Delete 3 runs". */
export function deleteRunsWords(count: number): string {
  return count === 1 ? DELETE_RUN : `Delete ${pluralise(count, 'run')}`
}

/** The box's button for many leads: "Delete 5 leads". */
export function deleteLeadsWords(count: number): string {
  return `Delete ${pluralise(count, 'lead')}`
}

/** "Reset 6 Dec by Jo Sample", or "Reset 6 Dec" when sign-in was off. */
export function resetLabel(at: string, by?: string | null): string {
  return by ? `Reset ${formatShortDate(at)} by ${by}` : `Reset ${formatShortDate(at)}`
}

/** "Deleted 6 Dec by Jo Sample", for a deleted run's own page. */
export function deletedLabel(at: string, by?: string | null): string {
  return by ? `Deleted ${formatShortDate(at)} by ${by}` : `Deleted ${formatShortDate(at)}`
}

/** A Restore button's name, by what it brings back: "Restore the run of 6 Dec from its Reset". */
export function restoreResetLabel(name: string): string {
  return `${RESTORE} ${name} from its Reset`
}

export function restoreDeletedLabel(name: string): string {
  return `${RESTORE} ${name} from the recycle bin`
}

// --- Where people choose (choice 11) ------------------------------------------------------------

/** What each of the three is for. The boxes show them, each name in bold. */
export const ONE_JOB_EACH = [
  'Reject: a bad lead. Its reason teaches the rules.',
  'Reset: an old test run. Its companies can be researched again.',
  'Delete: clutter, like a duplicate.',
] as const

// --- The Runs page's bar ------------------------------------------------------------------------

export const TICK_RUNS = 'Tick runs to reset or delete them.'
export const TICK_PAGE_OF_RUNS = 'Tick every run on this page'

export function runsTickedWords(count: number): string {
  return `${pluralise(count, 'run')} ticked`
}

/** A row's box, by the run's start: "Tick the run of 6 Dec, 9:14 am". */
export function tickRunWords(started: string): string {
  return `Tick the run of ${started}`
}

/** A run that is still going can't be ticked, and says why. */
export function runGoingWords(started: string): string {
  return `The run of ${started} is still going. Reset or delete it once it ends.`
}

// --- The Runs page's tabs, a row's Reset and the Reset tab's Restore (7 Dec 2026) ----------------

export const ALL_RUNS_TAB = 'All runs'
export const RESET_RUNS_TAB = 'Reset runs'
export const TICK_RESET_RUNS = 'Tick reset runs to restore them.'
export const RESET_ROW = 'Reset'
export const NO_RESET_RUNS = 'No reset runs.'
export const NO_RESET_RUNS_NOTE = 'A run you reset shows here, with Restore.'

/** The Reset tab's badge, read aloud: "3 reset runs". */
export function resetCountWords(count: number): string {
  return pluralise(count, 'reset run')
}

/** A row's Reset button, by the run's start: "Reset the run of 6 Dec, 9:14 am". */
export function resetRowWords(started: string): string {
  return `Reset the run of ${started}`
}

/** "Restore run" for one ticked run, "Restore 3 runs" for more, and "Restore runs" before any. */
export function restoreRunsWords(count: number): string {
  if (count === 1) return 'Restore run'
  return count === 0 ? 'Restore runs' : `Restore ${pluralise(count, 'run')}`
}

export function restoreResetTitle(count: number): string {
  return count === 1
    ? 'Restore this run from its Reset?'
    : `Restore ${pluralise(count, 'run')} from their Reset?`
}

/** What a Restore of reset runs does, before it is confirmed. */
export const RESTORE_RESET_NOTE =
  'Their test leads become normal leads again, so later runs skip these companies, as before the Reset. A company with a newer lead keeps the newer one.'

// --- The Reset box (choice 4) -------------------------------------------------------------------

export function resetTitle(count: number): string {
  return count === 1 ? 'Reset this run?' : `Reset ${pluralise(count, 'run')}?`
}

function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`
}

/** "3 stay as they are: 2 in HubSpot and 1 rejected." */
function keptWords(preview: ResetPreview): string {
  const parts = [
    preview.kept_in_hubspot > 0 ? `${formatNumber(preview.kept_in_hubspot)} in HubSpot` : null,
    preview.kept_rejected > 0 ? `${formatNumber(preview.kept_rejected)} rejected` : null,
    preview.kept_watched > 0 ? `${formatNumber(preview.kept_watched)} watched` : null,
  ].filter((part): part is string => part !== null)
  const head =
    preview.leads_kept === 1
      ? '1 stays as it is'
      : `${formatNumber(preview.leads_kept)} stay as they are`
  return `${head}: ${listed(parts)}.`
}

/**
 * Choice 4's numbers, a sentence each: what changes and what it may cost later, what stays, and
 * what was done before. "12 leads become test leads, so the next runs can research these companies
 * again, at up to US$2.50 each. 3 stay as they are: 2 in HubSpot and 1 rejected."
 */
export function resetNumbers(preview: ResetPreview): string[] {
  if (preview.runs === 0) {
    return [
      preview.runs_already_reset === 1
        ? 'This run was reset before. Restore it first to reset it again.'
        : 'These runs were reset before. Restore them first to reset them again.',
    ]
  }
  const cap = formatMoney(preview.research_cap_usd)
  const count = preview.leads_reset
  const lines = [
    count === 0
      ? 'No lead becomes a test lead, so no company is researched again.'
      : count === 1
        ? `1 lead becomes a test lead, so the next runs can research its company again, at up to ${cap}.`
        : `${formatNumber(count)} leads become test leads, so the next runs can research these companies again, at up to ${cap} each.`,
  ]
  if (preview.leads_kept > 0) lines.push(keptWords(preview))
  if (preview.already_test > 0) {
    lines.push(
      preview.already_test === 1
        ? '1 is a test lead already.'
        : `${formatNumber(preview.already_test)} are test leads already.`,
    )
  }
  if (preview.runs_already_reset > 0) {
    lines.push(
      preview.runs_already_reset === 1
        ? '1 run was reset before, so it stays as it is.'
        : `${formatNumber(preview.runs_already_reset)} runs were reset before, so they stay as they are.`,
    )
  }
  return lines
}

/** "Run reset. 12 leads are test leads now." */
export function resetToast(done: ResetDone): string {
  if (done.runs === 0) return 'Nothing changed: these runs were reset before.'
  const head = done.runs === 1 ? 'Run reset.' : `${pluralise(done.runs, 'run')} reset.`
  const leads =
    done.leads_reset === 0
      ? 'No lead changed.'
      : done.leads_reset === 1
        ? '1 lead is a test lead now.'
        : `${formatNumber(done.leads_reset)} leads are test leads now.`
  return `${head} ${leads}`
}

/**
 * "Restored 12 leads. 1 stayed a test lead, because its company has a newer lead." `asked`: how
 * many runs were to be restored. None was: someone restored it first (the T1-6 check).
 */
export function restoredResetToast(back: ResetBack, asked = 1): string {
  if (back.runs === 0) {
    return asked === 1
      ? "Nothing changed: this run isn't reset any more."
      : "Nothing changed: these runs aren't reset any more."
  }
  const head =
    back.restored > 0
      ? `Restored ${pluralise(back.restored, 'lead')}.`
      : back.runs === 1
        ? 'Run restored.'
        : `${pluralise(back.runs, 'run')} restored.`
  if (back.stayed_test === 0) return head
  const stayed =
    back.stayed_test === 1
      ? '1 stayed a test lead, because its company has a newer lead.'
      : `${formatNumber(back.stayed_test)} stayed test leads, because their companies have newer leads.`
  return `${head} ${stayed}`
}

// --- The Delete box (choices 8 and 9) -----------------------------------------------------------

/** What a Delete does, and how to start a company over instead. */
export const RECYCLE_BIN =
  "They move to the recycle bin. The Lead Finder still remembers them, so their companies aren't researched again within 30 days. To research a company again, reset its run instead."

/** "Delete this run and its 14 leads?" Before the preview's numbers: "Delete this run?" */
export function deleteRunsTitle(count: number, leads?: number): string {
  const what = count === 1 ? 'this run' : pluralise(count, 'run')
  if (!leads) return `Delete ${what}?`
  const whose = count === 1 ? 'its' : 'their'
  return leads === 1
    ? `Delete ${what} and ${whose} lead?`
    : `Delete ${what} and ${whose} ${formatNumber(leads)} leads?`
}

/**
 * The Delete box's lines for runs: the recycle bin, then the leads sent to HubSpot, which stay
 * where they are (a run's Delete leaves them in every list too).
 */
export function deleteRunsNumbers(preview: RunDeletePreview, count: number): string[] {
  if (preview.runs === 0) {
    return [
      count === 1
        ? 'This run is in the recycle bin already.'
        : 'These runs are in the recycle bin already.',
    ]
  }
  const lines = [
    preview.leads > 0
      ? RECYCLE_BIN
      : preview.runs === 1
        ? 'It moves to the recycle bin.'
        : 'They move to the recycle bin.',
  ]
  const sent = preview.leads_in_hubspot
  if (sent > 0) {
    const whose = preview.runs === 1 ? 'Its' : 'Their'
    lines.push(
      sent === 1
        ? `${whose} 1 lead in HubSpot stays where it is, in Contour and in HubSpot.`
        : `${whose} ${formatNumber(sent)} leads in HubSpot stay where they are, in Contour and in HubSpot.`,
    )
  }
  if (preview.runs_already_deleted > 0) {
    lines.push(
      preview.runs_already_deleted === 1
        ? '1 run is in the recycle bin already.'
        : `${formatNumber(preview.runs_already_deleted)} runs are in the recycle bin already.`,
    )
  }
  return lines
}

/** "Delete 5 leads?", for the box many leads get. */
export function deleteLeadsTitle(count: number): string {
  return `Delete ${pluralise(count, 'lead')}?`
}

/** A ticked lead sent to HubSpot is deleted here, and stays in HubSpot: "2 are in HubSpot. They stay there." */
export function inHubSpotWords(count: number): string {
  return count === 1
    ? '1 is in HubSpot. It stays there.'
    : `${formatNumber(count)} are in HubSpot. They stay there.`
}

/** "Lead deleted." or "5 leads deleted." */
export function leadsDeletedToast(done: LeadsDeleted): string {
  if (done.deleted === 0) {
    return done.already_deleted === 1
      ? 'Nothing changed: this lead was deleted before.'
      : 'Nothing changed: these leads were deleted before.'
  }
  return done.deleted === 1 ? 'Lead deleted.' : `${pluralise(done.deleted, 'lead')} deleted.`
}

/**
 * Under one lead's toast, on the card and on Results, when the lead was sent to HubSpot: "It stays
 * in HubSpot." Many leads' box says so before they go (`inHubSpotWords`).
 */
export function leadsDeletedNote(done: LeadsDeleted): string | undefined {
  return done.deleted === 1 && done.in_hubspot > 0 ? 'It stays in HubSpot.' : undefined
}

/** "Run deleted, with its 14 leads." */
export function runsDeletedToast(done: RunsDeleted): string {
  if (done.runs === 0) return 'Nothing changed: these runs were deleted before.'
  const head = done.runs === 1 ? 'Run deleted' : `${pluralise(done.runs, 'run')} deleted`
  if (done.leads === 0) return `${head}.`
  return `${head}, with ${done.runs === 1 ? 'its' : 'their'} ${pluralise(done.leads, 'lead')}.`
}

/** An admin's Restore of deleted runs: "Run restored, with its 14 leads." */
export function runsRestoredToast(back: RunsRestored): string {
  if (back.runs === 0) return "Nothing changed: these runs weren't deleted."
  const head = back.runs === 1 ? 'Run restored' : `${pluralise(back.runs, 'run')} restored`
  if (back.leads === 0) return `${head}.`
  return `${head}, with ${back.runs === 1 ? 'its' : 'their'} ${pluralise(back.leads, 'lead')}.`
}

/** An admin's Restore of deleted leads: "Lead restored." */
export function leadsRestoredToast(back: LeadsRestored): string {
  if (back.restored === 0) return "Nothing changed: these leads weren't deleted."
  return back.restored === 1 ? 'Lead restored.' : `${pluralise(back.restored, 'lead')} restored.`
}

// --- A run's own page ---------------------------------------------------------------------------

/** Under a reset run's label. */
export const RESET_NOTE =
  'The leads nobody had acted on are test leads now, so the next runs can research their companies again. Show reset leads lists them.'

/** Under a deleted run's label. */
export const DELETED_NOTE =
  "This run is in the recycle bin, with its leads that aren't in HubSpot. Every list leaves them out."

/** A reset run's or a test set run's page, with Show reset leads off and no other lead. */
export const TEST_LEADS_HIDDEN =
  "Its leads are test leads, so they're hidden. Show reset leads lists them."

/** A deleted run, for someone who isn't an admin. */
export const ASK_AN_ADMIN = 'Only an admin can restore it.'

/** A deleted run's list of companies, for someone who isn't an admin: its leads aren't listed. */
export const DELETED_LEADS_HIDDEN = 'Its leads are in the recycle bin with it.'

// --- Test spend (choice 3) ----------------------------------------------------------------------

/** A test set run's or a reset run's cost per good lead, on the review bar and the run's page. */
export const NO_PER_GOOD_FOR_TEST_SPEND = "It's test spend, so it has no cost per good lead."

/** Admin's Runs and cost: "Test spend this month: US$4.20, from 2 runs. ..." */
export function testSpendLine(cost: string, runs: number): string {
  if (runs === 0) return 'No test spend this month.'
  return `Test spend this month: ${formatMoney(cost)}, from ${pluralise(runs, 'test set or reset run')}. It's in every total, but not in the cost per good lead.`
}
