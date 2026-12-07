/**
 * Finance's names (PLAN-V35 T2-3): the few words the menu, Home's card and the quick action need.
 * This file is in the first visit, so it holds only those. Every other word on Finance's pages is
 * in `words.ts`, which loads with the pages.
 */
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

/** Card coding (PLAN-V35 T3-4): the page's name, what it is for, and what Ctrl+K also finds it by. */
export const CARD_CODING = 'Card coding'
export const CARD_PURPOSE =
  'Load the company card statement, give each line an account, and export the month for Xero or MYOB.'
export const CARD_KEYWORDS = ['finance', 'credit card', 'card statement', 'account codes', 'xero', 'myob']
