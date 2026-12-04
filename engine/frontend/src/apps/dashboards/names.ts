/**
 * The Reporting tab's name and the words the menu, Home and Ctrl+K show (PLAN-V30 T3-1; named
 * Reporting since PLAN-V31 T3-1, choice 22, as HubSpot names it: Reporting, then its dashboards).
 * In a file of its own because the first visit holds it (`module.tsx`); the page's other words
 * load with the page (`words.ts`), as Research's do. The folder keeps its old name, `dashboards`,
 * as the API and the ticks do.
 */

export const REPORTING_NAME = 'Reporting'
export const REPORTING_DESCRIPTION =
  "Each dashboard answers one question about the team, with today's answer, the numbers behind it and who to call next."
export const REPORTING_PURPOSE = "Today's answer to each team question, and what to do next."
/**
 * More words Ctrl+K finds the tab by: its old name first, so "dashboard" still finds it (choice
 * 22). Not "pipeline" or "deals": those find the Deals tab, and Enter takes the first project that
 * matches at all (`shell/command-order.ts`).
 */
export const REPORTING_KEYWORDS = [
  'dashboard',
  'dashboards',
  'kpi',
  'targets',
  'bd',
  'first meetings',
  'funnel',
  'numbers',
]

// --- Home's Reporting card (PLAN-V31 T3-2, choice 25): in the first visit with its frame ---------

/** Its link to the tab, for a screen reader: the eye reads "Open" and the arrow. */
export const OPEN_REPORTING = `Open ${REPORTING_NAME}`
/** For a screen reader while its lines come. */
export const LOADING_REPORTING = 'Loading how each dashboard stands.'
