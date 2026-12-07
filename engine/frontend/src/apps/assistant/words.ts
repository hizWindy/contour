/**
 * The Assistant's words that more than one file shows (PLAN-V22): the menu, Home, Ctrl+K and the
 * page itself, so Today has one name and one sentence everywhere (DESIGN.md "Same thing, same
 * look"). In the first visit, so it holds short strings only.
 */

/** The tab's name, in the menu, on Home, in Ctrl+K and in the breadcrumbs. */
export const ASSISTANT_NAME = 'Assistant'

/**
 * Words every page and action of the Assistant also answers to in Ctrl+K: the tab's name, and the
 * menu group Meetings and Call logs sat in until PLAN-V22, so old habits still find them.
 */
export const ASSISTANT_KEYWORDS: readonly string[] = ['assistant', 'relationships']

/** Its first page. */
export const TODAY = 'Today'

/**
 * What Today is for (choice 6), under its name on Home's Assistant card. Since PLAN-V33 Part 4,
 * Today shows deal steps, not deals to nudge (these words TBC at the look).
 */
export const TODAY_PURPOSE =
  'What to do next: your tasks, meetings, calls to confirm and deal steps, the most urgent first.'

// --- Tasks (PLAN-V33 T3-4, choice 15, "Words on screen") -----------------------------------------

/** Its name in the menu, Ctrl+K, the breadcrumbs and its title. */
export const TASKS = 'Tasks'

/** What Tasks is for, under its title and in Ctrl+K. */
export const TASKS_PURPOSE =
  'All your open HubSpot tasks, with or without a due date, and the ones you finished lately.'

// --- Weekly report (PLAN-V35 T5-2, choice 33) ----------------------------------------------------

/** Its name in the menu, Ctrl+K, the breadcrumbs and its title. */
export const WEEKLY_REPORT = 'Weekly report'

/** What it is for, under its title and in Ctrl+K. */
export const WEEKLY_REPORT_PURPOSE =
  'Your week in four numbers and three answers. Check it, then send it.'

/** Today's link to it, in Today's header. */
export const SEE_ALL_TASKS = 'See all tasks'

/** Open the review card empty, on Today and in Ctrl+K (PLAN-V23 T4-3, the plan's words). */
export const ADD_TASK = 'Add task'
export const EMAIL_THE_TEAM = 'Email the team'

// --- Home's "Needs you today" (PLAN-V31 T3-2, choice 25) ------------------------------------------

/** Its title, first on Home under the greeting. */
export const NEEDS_YOU_TODAY = 'Needs you today'
/** Its link to the whole list, on the Assistant's Today. */
export const SEE_ALL_IN_TODAY = 'See all in Today'
/** For a screen reader while its rows come. */
export const LOADING_NEEDS_YOU = 'Loading what needs you today.'

// --- The phone Home (PLAN-V33 T5-2, choices 31, 32 and 34) ----------------------------------------

/**
 * The quick actions the Assistant brings: Speak, which opens the voice bar as V does (the top
 * bar's button says the same, `voice/words.ts`), and Log a call, which opens Call logs with a new
 * call (as Ctrl+K's entry, `apps/companies/words.ts`).
 */
export const SPEAK = 'Speak'
export const LOG_A_CALL = 'Log a call'
