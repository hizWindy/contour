/**
 * Finance's words on screen (PLAN-V35 "Words on screen", choices 9 and 12 to 19), in one place, so
 * a claim reads the same on My claims, on Claims to approve, on Home and in Ctrl+K. Plain words,
 * sentence case, and buttons that say what happens (DESIGN.md "Words on screen").
 *
 * The plan's own words are kept as they are: "My claims", "New claim", "Add the receipt", "Sent",
 * "Approved", "Sent back", "Paid", "Claims to approve", "Approve 4 claims", "Send back", "What
 * needs fixing?", "Mark paid", "Download for the pay run", "No receipt", "Over the limit" and
 * "Waiting 8 days". A claim's step and its flags come from the server in words (`status_word`,
 * `flag_words`); the maps here are for the filters, which have no claim to read them from.
 *
 * This file is in the first visit (the menu and Home's card read it), so it holds words only.
 */
import type { ClaimFlag, ClaimSkipped, ClaimStatus } from '@/api/hooks/finance'

export const FINANCE = 'Finance'
export const FINANCE_DESCRIPTION =
  'Claims for work costs staff paid themselves: send one with its receipt, and approve and pay them.'
/** What Ctrl+K also finds each page by. None is another page's word. */
export const MY_CLAIMS_KEYWORDS = [
  'finance',
  'expenses',
  'expense claim',
  'reimbursement',
  'receipt',
]
export const APPROVE_KEYWORDS = ['finance', 'approve', 'pay run', 'mark paid', 'reimbursement']
export const NEW_CLAIM_KEYWORDS = ['finance', 'send a claim', 'expense', 'receipt', 'reimbursement']

export const MY_CLAIMS = 'My claims'
export const MY_CLAIMS_PURPOSE =
  'Send a claim for a work cost you paid yourself, and see where each one is.'
export const NEW_CLAIM = 'New claim'
export const CLAIMS_TO_APPROVE = 'Claims to approve'
export const APPROVE_PURPOSE =
  'Approve claims, send one back with a note, and mark them paid. Contour pays no one: this keeps the record.'
export const OPEN_FINANCE = 'Open My claims'

// --- Steps and flags ------------------------------------------------------------------------------

export const STATUSES: readonly ClaimStatus[] = [
  'sent',
  'approved',
  'paid',
  'sent_back',
  'withdrawn',
]

export const STATUS_WORDS: Readonly<Record<ClaimStatus, string>> = {
  sent: 'Sent',
  approved: 'Approved',
  paid: 'Paid',
  sent_back: 'Sent back',
  withdrawn: 'Withdrawn',
}

/** What each step means for the claim's own person, in one line. */
export const STATUS_MEANING: Readonly<Record<ClaimStatus, string>> = {
  sent: 'Waiting for an approver.',
  approved: 'Approved. It will be paid in the next pay run.',
  paid: 'Paid.',
  sent_back: 'Sent back to you. Fix it, and it is sent again.',
  withdrawn: 'Withdrawn. Nothing more happens to it.',
}

export const FLAG_FILTER_WORDS: Readonly<Record<ClaimFlag | 'any', string>> = {
  any: 'Any flag',
  no_receipt: 'No receipt',
  over_limit: 'Over the limit',
  waiting: 'Waiting 8 days',
}

/** "1 claim", "4 claims". */
export function claimsWords(count: number): string {
  return `${count.toLocaleString('en-AU')} ${count === 1 ? 'claim' : 'claims'}`
}

// --- My claims ------------------------------------------------------------------------------------

export const LOADING_CLAIMS = 'Loading the claims.'
export const LOADING_CLAIM = 'Loading the claim.'
export const CLAIMS_FAILED = "The claims couldn't be loaded"
export const CLAIM_FAILED = "This claim couldn't be loaded"
export const ALL_STEPS = 'All'
export const STEP_LABEL = 'Step'
export const NO_CLAIMS = 'No claims yet.'
export const NO_CLAIMS_NEXT =
  'Paid for something for work? Send it with New claim. It takes about a minute.'
export const NO_CLAIMS_AT_STEP = 'No claims at this step.'
export const SHOW_ALL_MINE = 'Show all my claims'
export const NO_ACCOUNT_TITLE = 'Claims need an account'
export const NO_ACCOUNT_NEXT =
  'Sign-in is off here, so a claim would belong to nobody. Once people sign in, each person sends their own.'
export const CLAIM_GONE_TITLE = "That claim isn't open to you"
export const CLAIM_GONE_NEXT = "It may be someone else's, or it isn't there any more."
export const CLOSE_CLAIM = 'Close the claim'

// --- The form -------------------------------------------------------------------------------------

export const CHANGE_CLAIM = 'Change the claim'
export const FORM_INTRO = 'Fill this in from the receipt. It goes to an approver.'
export const DAY_LABEL = 'Day of the spend'
export const WHAT_FOR_LABEL = 'What was it for?'
export const WHAT_FOR_HINT = 'The shop, or what you paid for.'
export const CATEGORY_LABEL = 'Category'
export const CATEGORY_PICK = 'Pick a category'
export const AMOUNT_LABEL = 'Amount, GST included'
export const AMOUNT_HINT = 'In dollars and cents, like 84.50.'
export const NO_GST = 'No GST on this receipt'
export const GST_HINT = 'Left off, GST is worked out as the amount divided by 11.'
export const JOB_LABEL = 'Client job'
export const JOB_CHANGE = 'Change the client job'
export const JOB_SEARCH = 'Find a job or a company'
export const JOB_HINT = 'Type two letters or more.'
export const JOB_NONE_FOUND = 'No job or company matches.'
export const JOB_LOADING = 'Looking for jobs.'
export const JOB_FAILED = "The jobs couldn't be loaded. Try again."
export const JOB_GROUPS = {
  ops_job: 'Jobs',
  hubspot_company: 'Companies',
  none: 'No client',
} as const
export const NO_CLIENT = 'No client (office cost)'
export const NOTE_LABEL = 'Note'
export const NOTE_HINT = 'Optional. Anything the approver should know.'
export const ADD_RECEIPT = 'Add the receipt'
export const RECEIPT_HINT = 'A photo or a PDF, 2 MB at most. A big photo is made smaller for you.'
export const TAKE_PHOTO = 'Take a photo'
export const CHOOSE_FILE = 'Choose a file'
export const SWAP_RECEIPT = 'Swap the receipt'
export const REMOVE_RECEIPT = 'Remove the receipt'
export const RECEIPT_READING = 'Getting the receipt ready.'
export const NO_RECEIPT_YET =
  'No receipt yet. You can still send it: the approver sees "No receipt".'
export const SEND_CLAIM = 'Send claim'
export const SENDING = 'Sending…'
export const SAVE_CHANGES = 'Save changes'
export const SAVE_AND_SEND = 'Save and send again'
export const SAVING = 'Saving…'
export const CANCEL = 'Cancel'
export const CLAIM_SENT = 'Claim sent.'
export const CLAIM_SAVED = 'Claim saved.'
export const CLAIM_SENT_AGAIN = 'Claim sent again.'
export const SEND_FAILED = "The claim wasn't sent"
export const SAVE_FAILED = "The claim wasn't saved"
export const SENDS_AGAIN = 'Saving sends the claim again.'
export const RECEIPT_CHANGE_SENDS_AGAIN =
  'Swapping or removing the receipt sends the claim again too.'

export const FIELD_WORDS = {
  day: 'Pick the day of the spend.',
  dayLate: "The day can't be after today.",
  whatFor: 'Say what it was for.',
  category: 'Pick a category.',
  amount: 'Enter the amount in dollars and cents, like 84.50.',
  amountZero: 'Enter an amount above A$0.',
} as const

/** "Enter A$100,000.00 or less." */
export function amountTooBig(max: string): string {
  return `Enter ${max} or less.`
}

/** A note under the amount once it is over the limit: it can still be sent. */
export function overLimitNote(limit: string): string {
  return `Over the ${limit} limit. You can still send it: the approver sees "Over the limit".`
}

/** Why a picked file can't be a receipt, in plain words, before anything is sent. */
export const FILE_WORDS = {
  kind: "That file isn't a JPEG, a PNG or a PDF. Take a photo, or choose another file.",
  empty: 'That file is empty. Choose another one.',
} as const

export function fileTooBig(size: string, max: string): string {
  return `That file is ${size}. A receipt can be ${max} at most. Take a new photo, or choose a smaller file.`
}

/** "Sent back by Pat Sample" over the approver's note. */
export function sentBackBy(name: string | null): string {
  return name ? `Sent back by ${name}` : 'Sent back'
}

// --- One claim ------------------------------------------------------------------------------------

export const RECEIPT = 'Receipt'
export const OPEN_RECEIPT = 'Open the receipt'
export const OPEN_RECEIPT_PDF = 'Open the receipt (PDF)'
export const RECEIPT_ALT = 'The receipt'
export const NO_RECEIPT = 'No receipt'
export const WITHDRAW = 'Withdraw'
export const WITHDRAW_TITLE = 'Withdraw this claim?'
export const WITHDRAW_BODY =
  "It stays in your list as Withdrawn, and it can't be sent again. For the same cost, send a new claim."
export const WITHDRAW_YES = 'Withdraw the claim'
export const CLAIM_WITHDRAWN = 'Claim withdrawn.'
export const REMOVE_RECEIPT_TITLE = 'Remove the receipt?'
export const REMOVE_RECEIPT_BODY = 'The file is deleted. The approver then sees "No receipt".'
export const RECEIPT_REMOVED = 'Receipt removed.'
export const RECEIPT_SAVED = 'Receipt saved.'
export const KEEP = 'Keep it'
export const OWN_CLAIM = 'This is your own claim. Another approver decides it.'
export const YOURS = 'Your claim'
export const GST_LABEL = 'GST in it'
export const SENT_LABEL = 'Sent'
export const DECIDED_APPROVED = 'Approved by'
export const DECIDED_SENT_BACK = 'Sent back by'
export const PAID_LABEL = 'Paid'
export const PERSON_LABEL = 'For'

export const DAY_FACT = 'Day of the spend'
export const WHAT_FOR_FACT = 'What for'
export const NOTE_FACT = 'Note'
export const CHANGE = 'Change'
export const RECEIPT_FAILED = "The receipt wasn't saved"
export const WITHDRAW_FAILED = "The claim wasn't withdrawn"
export const CLAIM_TITLE = 'Claim'
export const NEW_TAB = '(opens in a new tab)'

/** "Approved by Pat Sample on 7 Dec 2026". */
export function decidedWords(name: string | null, day: string | null): string {
  const who = name ?? 'An approver'
  return day ? `${who} on ${day}` : who
}

/** "Waiting 3 days", "Sent today". Only while a claim is Sent or Approved. */
export function waitingWords(days: number): string {
  if (days <= 0) return 'Sent today'
  return days === 1 ? 'Waiting 1 day' : `Waiting ${days.toLocaleString('en-AU')} days`
}

// --- The approver's page --------------------------------------------------------------------------

export const APPROVE = 'Approve'
export const UNDO = 'Undo'
export const UNDO_APPROVE = 'Undo approve'
export const SEND_BACK = 'Send back'
export const WHAT_NEEDS_FIXING = 'What needs fixing?'
export const SEND_BACK_HINT =
  'The person sees this note first. They fix the claim, and it comes back to you.'
export const SEND_BACK_EMPTY = 'Say what needs fixing.'
export const MARK_PAID = 'Mark paid'
export const PAY_DATE = 'Pay date'
export const PAY_DATE_HINT =
  'The day the money went out. Contour pays no one: this only records it.'
export const PAY_DATE_LATE = "The pay date can't be after today."
export const PAY_DATE_EMPTY = 'Pick the pay date.'
export const PAY_RUN = 'Download for the pay run'
export const PAY_RUN_NOTE = 'Every approved claim not paid yet, with a total for each person.'
export const PAY_RUN_BUSY = 'Getting the file…'
export const PICK_ALL = 'Pick every claim on this page that can change'
export const NO_MATCH = 'No claims match.'
export const NO_MATCH_NEXT = 'Change a filter, or show every claim.'
export const SHOW_ALL = 'Show all claims'
export const NONE_AT_ALL = 'No claims yet.'
export const NONE_AT_ALL_NEXT = 'A claim shows here as soon as someone sends one.'
export const VIEW_ONLY =
  'View only. You can look at the claims and download the pay run, but not change them.'
export const FLAG_LABEL = 'Flag'
export const PERSON_FILTER = 'Person'
export const EVERYONE = 'Everyone'
export const ANY_CATEGORY = 'Every category'
export const NO_FLAG_FILTER = 'With or without a flag'
export const AGE_LABEL = 'Sent'
export const ANY_AGE = 'Any time'
export const AGE_WORDS = {
  '0-2': '0 to 2 days ago',
  '3-7': '3 to 7 days ago',
  '8+': '8 days ago or more',
} as const
export const ORDER_LABEL = 'Order'
export const ORDER_WORDS = { oldest: 'Longest wait first', newest: 'Newest first' } as const
export const FILTERS = 'Filters'
export const EVERY_STEP = 'Every step shows until you pick one.'
export const REMOVE_FILTER = 'Remove this filter'

export const UNKNOWN_PERSON = 'Someone else'

/** A row's tick box, for a screen reader: "Pick Jo Sample's claim: Taxi to site". */
export function pickOne(name: string, whatFor: string): string {
  return `Pick ${name}'s claim: ${whatFor}`
}

/** "Approve 4 claims" (the plan's words), "Approve 1 claim". */
export function approveWords(count: number): string {
  return `${APPROVE} ${claimsWords(count)}`
}

export function markPaidWords(count: number): string {
  return `Mark ${claimsWords(count)} paid`
}

export function undoApproveWords(count: number): string {
  return `${UNDO_APPROVE} for ${claimsWords(count)}`
}

export function pickedWords(count: number): string {
  return `${count.toLocaleString('en-AU')} picked`
}

export function approvedToast(count: number): string {
  return `${claimsWords(count)} approved.`
}

export function undoneToast(count: number): string {
  return count === 1 ? 'Approval undone for 1 claim.' : `Approval undone for ${claimsWords(count)}.`
}

export function paidToast(count: number): string {
  return `${claimsWords(count)} marked paid.`
}

export function sentBackToast(name: string): string {
  return `Claim sent back to ${name}.`
}

/** The list's totals: "12 claims match", with the amount beside it. */
export function matchWords(count: number): string {
  return count === 1 ? '1 claim matches' : `${claimsWords(count)} match`
}

/** "Spent in December 2026", for a link from Reporting that keeps a month. */
export function monthWords(kind: 'spent' | 'paid', month: string): string {
  return `${kind === 'spent' ? 'Spent' : 'Paid'} in ${month}`
}

export function paidDaysWords(days: number): string {
  return days === 1 ? 'Paid today' : `Paid in the last ${days.toLocaleString('en-AU')} days`
}

export const SEND_BACK_TITLE = 'Send this claim back?'
export const SEND_BACK_YES = 'Send it back'
export const SEND_BACK_FAILED = "The claim wasn't sent back"
export const MARK_PAID_HINT = 'Only approved claims can be marked paid.'
export const NOT_CHANGED = 'Nothing was changed'

/** The pay dialog's title: "Mark 3 claims paid?" */
export function markPaidTitle(count: number): string {
  return `${markPaidWords(count)}?`
}

/** Over the claims a batch left as they were: "2 claims were left as they were". */
export function skippedTitle(count: number): string {
  return count === 1 ? '1 claim was left as it was' : `${claimsWords(count)} were left as they were`
}

export const SKIPPED_CLOSE = 'Hide this'
export const A_CLAIM = 'A claim'

/** Why a batch left a claim as it was, in plain words. The server's own sentence is the fallback. */
export const SKIP_WORDS: Readonly<Record<ClaimSkipped['reason'], string>> = {
  own_claim: "It's your own claim. Another approver decides it.",
  not_found: "It isn't there any more.",
  already_approved: 'It was approved already.',
  already_paid: 'It was paid already.',
  already_sent_back: 'It was sent back already.',
  withdrawn: 'Its person withdrew it.',
  not_approved: "It isn't approved yet.",
  pay_date_before_claim: 'The pay date is before the day of the spend.',
  changed: 'Someone else changed it just now. Look at it again, then decide.',
}

export function skipWords(skipped: Pick<ClaimSkipped, 'reason' | 'detail'>): string {
  return Object.hasOwn(SKIP_WORDS, skipped.reason)
    ? SKIP_WORDS[skipped.reason]
    : skipped.detail.trim() || 'It was left as it was.'
}

// --- Home and Ctrl+K ------------------------------------------------------------------------------

export const HOME_LOADING = 'Loading your claims.'
export const HOME_FAILED = "Your claims couldn't be loaded."
export const HOME_NONE = 'No claims yet.'
export const HOME_NEWEST = 'Your newest claims'

/** Home's line for an approver: "4 claims wait for an approver". */
export function waitingForApprover(count: number): string {
  return count === 1
    ? '1 claim waits for an approver'
    : `${claimsWords(count)} wait for an approver`
}

/** Finance's status line on the phone Home: what each fact counts. */
export const CLAIMS_SENT_BACK = {
  noun: ['claim', 'claims'],
  tail: 'sent back to you',
} as const
export const CLAIMS_TO_APPROVE_FACT = {
  noun: ['claim', 'claims'],
  tail: 'to approve',
} as const
