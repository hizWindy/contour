/**
 * Card coding's refusals in plain words (PLAN-V35 T3-4): one line for each code the server may
 * answer with (`apps/finance/api_card.py`), so the page says the same thing wherever it happens.
 * A code this file doesn't know says the server's own words, which are plain too.
 */
import { toApiProblem, type ApiProblem } from '@/api/client'
import { changeDetail } from '@/lib/problems'

const PROBLEM_WORDS: Readonly<Record<string, string>> = {
  // Who may.
  feature_not_allowed: 'Card coding needs the "Code the card statement" tick. Ask an admin for it.',
  viewer_read_only: 'Your account can look and not change things. Ask an admin if you need to.',
  // Gone.
  statement_not_found: "That card statement isn't there any more. Someone may have deleted it.",
  card_line_not_found: "That card line isn't there any more. Its statement may have been deleted.",
  export_not_found: "That export isn't there any more. It may have been undone already.",
  receipt_not_found: 'This card line has no receipt.',
  // Someone or something got there first.
  line_changed:
    'Someone else changed this line. Your change was not saved. The line now shows their change. Check it, then make yours again.',
  line_exported:
    'This line was exported, so it is locked. Your change was not saved. Undo the export to change it.',
  statement_exported:
    "Some of this statement's lines were exported, so it can't be deleted. Undo the export first.",
  nothing_new: 'Every line of this file is loaded already, so nothing new was loaded.',
  nothing_to_export: 'No line of this month is coded and waiting, so there is nothing to export.',
  accounts_missing: 'Load the account list first. Suggestions need the accounts to pick from.',
  // The file.
  csv_too_large: 'The file is too large. Split it, and load each part.',
  receipt_too_big: 'That file is too big. A receipt can be 2 MB at most.',
  csv_unreadable: "This file can't be read. Save it as a CSV file (comma separated), then load that.",
  csv_columns: 'Say which column is which: the date, the description and the amount each need one.',
  month_not_started: "A statement's month can't be after this month. Pick this month or an earlier one.",
  no_accounts: 'No account in this file can be read. Check it is the chart of accounts, as CSV.',
  account_not_found: "That account isn't on the account list. Pick one from the list.",
  account_off: 'That account was switched off. Pick another account.',
  receipt_type: "That file isn't a JPEG, a PNG or a PDF. Take a photo, or choose another file.",
  receipt_empty: 'That file is empty. Choose another one.',
}

/** Codes whose own words from the server say more than ours (which row, which column). */
const SERVER_SAYS_MORE: ReadonlySet<string> = new Set([
  'csv_unreadable',
  'csv_columns',
  'csv_too_large',
  'month_not_started',
])

/** The plain line for a refusal: ours for a code we know, else the server's own. */
export function cardProblemWords(error: unknown): string {
  const problem: ApiProblem = toApiProblem(error)
  const code = problem.code
  if (code !== null && Object.hasOwn(PROBLEM_WORDS, code)) {
    const own = PROBLEM_WORDS[code] ?? ''
    const detail = problem.detail?.trim() ?? ''
    return SERVER_SAYS_MORE.has(code) && detail !== '' ? detail : own
  }
  return changeDetail(problem) ?? problem.title
}

/** True for the refusal with this code. */
export function isCode(error: unknown, code: string): boolean {
  return toApiProblem(error).code === code
}
