/**
 * The Assistant's addresses (PLAN-V22 T2-1, choice 2). One place for them: the menu, Home, Ctrl+K
 * and each page's own `params.ts` read these, so a link never points at an old address.
 *
 * The code of Meetings and Call logs stays in `apps/companies/` (choice 3: it shares parts with
 * call prep and the company record), and the API keeps its `/api/v1/companies/...` paths. Only
 * the pages' addresses moved. The old ones still work (`old-addresses.ts`).
 *
 * This file is in the first visit (the menu reads it), so it holds the addresses and nothing else.
 */

/** Today, the Assistant's first page. */
export const TODAY_PATH = '/assistant'

/**
 * Tasks (PLAN-V33 T3-4, choice 15): all my open HubSpot tasks of any date, in five groups, then
 * Done lately. Its view, its types and its search are in the query (`tasks/params.ts`).
 */
export const TASKS_PATH = '/assistant/tasks'

/** Meetings: the client meetings and their pre-reads. A pre-read is `MEETINGS_PATH/{form_id}`. */
export const MEETINGS_PATH = '/assistant/meetings'

/**
 * The router's state on the way to Meetings that opens its "New pre-read" with the company filled
 * in (PLAN-V23 T4-2): the review card's "New pre-read", for a company with no meeting ahead. A
 * type only, so nothing more is in the first visit. Null: the dialog opens with no company.
 */
export interface NewPreReadState {
  newPreRead: { key: string; name: string } | null
}

/** Call logs: the calls a rep logged, to confirm, send to HubSpot and look back at. */
export const CALL_LOGS_PATH = '/assistant/call-logs'

/**
 * Call logs with its company picker open, for a new call: the phone Home's "Log a call" (PLAN-V33
 * choice 34). The same address as `callLogsHref('to_confirm', { log: true })`, which builds it
 * apart from the first visit (a test keeps the two the same).
 */
export const LOG_A_CALL_HREF = `${CALL_LOGS_PATH}?log=1`

/**
 * Weekly report (PLAN-V35 T5-2, choice 33): my own weeks, this week's to check and send. The
 * backend's Today item links here (`PAGE_LINK` in `apps/companies/weekly_report.py`), so the two
 * must stay the same. The week on screen is in the query (`weekly/rules.ts`).
 */
export const WEEKLY_REPORT_PATH = '/assistant/weekly-report'
