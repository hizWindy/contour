/**
 * The few words of Research that the first visit carries (PLAN-V29 T3-3): its name in the menu,
 * Ctrl+K and the breadcrumbs, and its Home card's. The page's own words are in `words.ts`, which
 * loads with the pages, so the first visit stays small. `words.ts` gives these too, so a page
 * imports from one place.
 */

export const RESEARCH_NAME = 'Research'
export const RESEARCH_PURPOSE = 'Research a company, and open the reports the team already has.'
export const RESEARCH_DESCRIPTION =
  "Research any company. A report keeps the source of every fact, and the newest is the company's current report."
export const RESEARCH_KEYWORDS = ['report', 'reports', 'findings', 'sources', 'what we know']
export const REPORT_CRUMB = 'Report'
export const BOX_TITLE = 'Research a company'
export const NAME_LABEL = 'Company name'
export const RUNNING_WORD = 'Researching'
export const FAILED_WORD = "Didn't finish"
export const LOADING_REPORTS = 'Loading the reports.'
export const HOME_NEWEST = 'Newest reports'
export const HOME_NONE = 'No reports yet.'
export const HOME_FAILED = "Can't load the reports right now."
export const OPEN_RESEARCH = 'Open Research'
