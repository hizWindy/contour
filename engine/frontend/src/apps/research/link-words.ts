/**
 * The words of Research's button on other pages (PLAN-V29 T3-4, choice 20; one button since
 * PLAN-V36 T4-1, choice 15): the company view, the call prep panel and the lead card. "Research: 3
 * days ago · Open", "Research this company" and "Research again" are the plans' own; the rest are
 * new, so TBC until Al-khair's look. They load with those pages, not with the Research tab's own
 * words (`words.ts` gives them on, so the tab imports from one place).
 */
import type { ReportRow } from '@/api/types'
import { formatRelative } from '@/lib/format'

/** "Research: 3 days ago" (the plan's words), from when it finished. */
export function researchedWords(row: Pick<ReportRow, 'finished_at' | 'created_at'>): string {
  return `Research: ${formatRelative(row.finished_at ?? row.created_at)}`
}
/** The button's end: "Open" on screen, and the whole of it for a screen reader. */
export const OPEN = 'Open'
export const OPEN_REPORT_LABEL = 'Open the research report'
export const RESEARCH_THIS = 'Research this company'
/** Beside a fresh report's button: the Research tab's box, asking for a new research. */
export const RESEARCH_AGAIN = 'Research again'
export const OPEN_REPORT = 'Open the report'
/** While the line asks what we have, for a screen reader. */
export const CHECKING_RESEARCH = 'Checking for a research report.'
