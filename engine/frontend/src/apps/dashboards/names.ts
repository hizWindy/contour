/**
 * The Dashboards tab's name and the words the menu, Home and Ctrl+K show (PLAN-V30 T3-1). In a
 * file of its own because the first visit holds it (`module.tsx`); the page's other words load
 * with the page (`words.ts`), as Research's do.
 */

export const DASHBOARDS_NAME = 'Dashboards'
export const DASHBOARDS_DESCRIPTION =
  "Each dashboard answers one question about the team, with today's answer, the numbers behind it and who to call next."
export const DASHBOARDS_PURPOSE = "Today's answer to each team question, and what to do next."
/**
 * More words Ctrl+K finds the tab by. Not "pipeline" or "deals": those find the Deals tab, and Enter
 * takes the first project that matches at all (`shell/command-order.ts`).
 */
export const DASHBOARDS_KEYWORDS = ['kpi', 'targets', 'bd', 'first meetings', 'funnel', 'numbers']
