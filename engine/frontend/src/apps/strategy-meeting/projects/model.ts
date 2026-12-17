/**
 * Key projects' list as the page shows it (PLAN-V38 choice 16): the API's projects as the kit's
 * rows, and what the filters keep. Plain data, no screen, so each rule is tested on its own
 * (`model.test.ts`).
 *
 * - **Money** comes as whole cents and goes to the kit as a Decimal string in A$, never a float.
 * - **Everyone or Mine, "Show only these" and the search** are the website's: each row carries
 *   what they need (`mine`, `changes`, the names). The search finds every word typed, in the
 *   company, the project, its place or a rep's name, whatever the case or accents.
 * - **The totals count only what shows:** a section's, a tab's, and the filter line's count.
 */
import type {
  StrategyGroup,
  StrategyGroupKey,
  StrategyProject,
  StrategyProjects,
  StrategySection,
} from '@/api/hooks/strategy-projects'
import type { ProjectMark, ProjectRowData, SectionTone } from '../kit'
import { UPDATES_PATH } from '../names'
import {
  DATE_PASSED,
  IN_THE_NEWS,
  movedWords,
  NEW,
  TALK_FIRST_MARK,
  valueChangeWords,
} from './words'

/** Whole cents as a Decimal string in dollars: 262000000 gives "2620000.00". */
export function centsToDecimal(cents: number): string {
  const all = BigInt(Math.round(cents))
  const negative = all < 0n
  const size = negative ? -all : all
  const whole = (size / 100n).toString()
  const part = (size % 100n).toString().padStart(2, '0')
  return `${negative ? '-' : ''}${whole}.${part}`
}

/** The same, for an amount that may be missing. */
export function centsOrNull(cents: number | null): string | null {
  return cents === null ? null : centsToDecimal(cents)
}

/** Each section's colour mark (choice 33). */
export const SECTION_TONES: Record<StrategySection['key'], SectionTone> = {
  bd_now: 'now',
  bd_next: 'next',
  bd_focus: 'focus',
  cr_now: 'now',
  cr_next: 'next',
}

/** "Focus follow-up projects" starts folded (choice 16). */
export const STARTS_FOLDED: ReadonlySet<StrategySection['key']> = new Set(['bd_focus'])

export type Who = 'everyone' | 'mine'

export interface Filters {
  who: Who
  /** "Show only these": the projects that changed since the last meeting. */
  changed: boolean
  /** The search box's words, as typed. */
  words: string
}

export const NO_FILTERS: Filters = { who: 'everyone', changed: false, words: '' }

/** Lower case, with no accents, so "Zoe" finds "Zoë". */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

/** The words a search looks for, each on its own. */
export function searchWords(typed: string): string[] {
  return plain(typed).split(/\s+/).filter(Boolean)
}

export function isFiltered(filters: Filters): boolean {
  return filters.who === 'mine' || filters.changed || searchWords(filters.words).length > 0
}

/** Whether a project shows with these filters. */
export function matches(project: StrategyProject, filters: Filters): boolean {
  if (filters.who === 'mine' && !project.mine) return false
  if (filters.changed && project.changes.length === 0) return false
  const words = searchWords(filters.words)
  if (words.length === 0) return true
  const text = plain(
    [
      project.company_name,
      project.deal_name,
      project.location,
      project.bd_rep?.name,
      project.cr_rep?.name,
    ]
      .filter(Boolean)
      .join(' '),
  )
  return words.every((word) => text.includes(word))
}

/** A section as it shows: its projects that match, and their count and total. */
export interface ShownSection {
  section: StrategySection
  projects: StrategyProject[]
  /** The shown projects' total, in whole cents. */
  totalCents: number
}

export interface ShownGroup {
  group: StrategyGroup
  sections: ShownSection[]
  count: number
  totalCents: number
}

function sumCents(projects: readonly StrategyProject[]): number {
  return projects.reduce((sum, project) => sum + (project.amount_cents ?? 0), 0)
}

/** Each group's sections, as the filters leave them. Unfiltered, the server's own totals. */
export function shownGroups(list: StrategyProjects, filters: Filters): ShownGroup[] {
  const filtered = isFiltered(filters)
  return list.groups.map((group) => {
    const sections = group.sections.map((section) => {
      const projects = filtered
        ? section.projects.filter((project) => matches(project, filters))
        : section.projects
      return {
        section,
        projects,
        totalCents: filtered ? sumCents(projects) : section.total_cents,
      }
    })
    return {
      group,
      sections,
      count: sections.reduce((sum, shown) => sum + shown.projects.length, 0),
      totalCents: filtered
        ? sections.reduce((sum, shown) => sum + shown.totalCents, 0)
        : group.total_cents,
    }
  })
}

/** Every project on the list, in its group's order. */
export function allProjects(list: StrategyProjects): StrategyProject[] {
  return list.groups.flatMap((group) => group.sections.flatMap((section) => section.projects))
}

/** One project by its id, wherever it is on the list. */
export function findProject(list: StrategyProjects | undefined, id: string | null) {
  if (!list || id === null) return null
  return allProjects(list).find((project) => project.id === id) ?? null
}

/** The rep a group's list names: the BD rep on Business development, the CR rep on Client relations. */
export function repOf(project: StrategyProject, group: StrategyGroupKey = project.group) {
  return group === 'bd' ? project.bd_rep : project.cr_rep
}

/** A project's marks after its company, in the prototype's order. */
function marksOf(project: StrategyProject): ProjectMark[] {
  const marks: ProjectMark[] = []
  if (project.new) marks.push({ kind: 'new', words: NEW })
  if (project.talk_first) marks.push({ kind: 'talk-first', words: TALK_FIRST_MARK })
  if (project.value_change_cents !== null && project.value_change_cents !== 0) {
    marks.push({
      kind: 'changed',
      words: valueChangeWords(centsToDecimal(project.value_change_cents)),
    })
  }
  if (project.in_the_news) marks.push({ kind: 'news', words: IN_THE_NEWS })
  return marks
}

/** A project as the kit's row draws it. */
export function rowOf(project: StrategyProject): ProjectRowData {
  return {
    id: project.id,
    company: project.company_name ?? project.deal_name,
    // The project's own name only when the company has its own line.
    project: project.company_name ? project.deal_name : null,
    place: project.location,
    marks: marksOf(project),
    value: centsOrNull(project.amount_cents),
    strategyBy: project.group === 'bd' ? project.strategy_on : null,
    contractBy: project.close_on,
    dateMark: project.date_passed
      ? { kind: 'passed', words: DATE_PASSED }
      : project.date_moved
        ? { kind: 'moved', words: movedWords(project.date_moves) }
        : null,
    rating: project.rating,
    status: project.status,
    updated: project.status_on,
    draftHref: project.my_draft ? UPDATES_PATH : null,
    rep: repOf(project)?.name ?? null,
    next: project.next_action
      ? {
          text: project.next_action.what,
          due: project.next_action.due_on,
          owner: project.next_action.owner?.name ?? null,
          late: project.next_action.late,
        }
      : null,
  }
}

/** The copy is old enough to say HubSpot is down (`STALE_AFTER_HOURS`), or there is none. */
export function copyIsStale(copiedAt: string | null, hours: number, now: number = Date.now()) {
  if (!copiedAt) return true
  const at = Date.parse(copiedAt)
  return Number.isNaN(at) || now - at > hours * 3_600_000
}
