/**
 * Key projects' list as the page shows it (PLAN-V38 choice 16): money in A$ from whole cents,
 * what Everyone or Mine, "Show only these" and the search keep, the totals of what shows, a
 * project as the kit's row, and when the copy is old enough to say HubSpot is down. Made-up names
 * only.
 */
import { describe, expect, it } from 'vitest'
import { UPDATES_PATH } from '../names'
import { JO, keyProjects, KIM, SAM, strategyProject } from './fixtures'
import {
  allProjects,
  copyIsStale,
  findProject,
  isFiltered,
  matches,
  NO_FILTERS,
  rowOf,
  searchWords,
  shownGroups,
  shownIds,
  stepsIn,
  type Filters,
} from './model'

const filters = (change: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...change })

describe('the filters', () => {
  it('reads the search as words, whatever the case, the accents or the spaces', () => {
    expect(searchWords('  Zoë   MELBOURNE ')).toEqual(['zoe', 'melbourne'])
    expect(searchWords('   ')).toEqual([])
    expect(isFiltered(NO_FILTERS)).toBe(false)
    expect(isFiltered(filters({ words: '  ' }))).toBe(false)
    expect(isFiltered(filters({ words: 'acme' }))).toBe(true)
    expect(isFiltered(filters({ who: 'mine' }))).toBe(true)
    expect(isFiltered(filters({ changed: true }))).toBe(true)
  })

  it('finds every word typed, in the company, the project, its place or a rep', () => {
    const project = strategyProject({
      company_name: 'Northwind Traders',
      deal_name: 'Head office over two levels',
      location: 'Melbourne',
      bd_rep: { account_id: null, name: 'Zoë Sample' },
      cr_rep: KIM,
    })
    expect(matches(project, filters({ words: 'northwind melb' }))).toBe(true)
    expect(matches(project, filters({ words: 'HEAD OFFICE' }))).toBe(true)
    expect(matches(project, filters({ words: 'zoe' }))).toBe(true)
    expect(matches(project, filters({ words: 'kim' }))).toBe(true)
    // Every word, not any.
    expect(matches(project, filters({ words: 'northwind sydney' }))).toBe(false)
  })

  it('keeps my projects for Mine, and the changed ones for "Show only these"', () => {
    const mine = strategyProject({ mine: true, changes: [] })
    const theirs = strategyProject({
      mine: false,
      changes: [
        {
          kind: 'new',
          from_on: null,
          to_on: null,
          from_cents: null,
          to_cents: null,
          from_section: null,
          to_section: null,
        },
      ],
    })
    expect(matches(mine, filters({ who: 'mine' }))).toBe(true)
    expect(matches(theirs, filters({ who: 'mine' }))).toBe(false)
    expect(matches(mine, filters({ changed: true }))).toBe(false)
    expect(matches(theirs, filters({ changed: true }))).toBe(true)
    expect(matches(theirs, filters({ who: 'mine', changed: true }))).toBe(false)
  })
})

describe('the totals of what shows', () => {
  it("keeps the server's own totals with no filter", () => {
    const list = keyProjects()
    const [bd, cr] = shownGroups(list, NO_FILTERS)
    expect(bd?.count).toBe(14)
    expect(bd?.totalCents).toBe(list.groups[0]?.total_cents)
    expect(cr?.count).toBe(4)
    expect(bd?.sections.map(({ section }) => section.key)).toEqual([
      'bd_now',
      'bd_next',
      'bd_focus',
    ])
    expect(bd?.sections[0]?.totalCents).toBe(list.groups[0]?.sections[0]?.total_cents)
  })

  it('counts and adds up only what shows: Mine for Jo', () => {
    const [bd, cr] = shownGroups(keyProjects({ me: JO }), filters({ who: 'mine' }))
    expect(bd?.sections.map(({ projects }) => projects.map((one) => one.company_name))).toEqual([
      ['Northwind Traders', 'Contoso Freight'],
      ['Acme Foods'],
      ['Northwind Group'],
    ])
    // 4.2M + 1.5M, 3.1M and 5.0M.
    expect(bd?.sections.map(({ totalCents }) => totalCents)).toEqual([
      570_000_000, 310_000_000, 500_000_000,
    ])
    expect(bd?.count).toBe(4)
    expect(bd?.totalCents).toBe(1_380_000_000)
    expect(cr?.count).toBe(1)
    expect(cr?.sections[1]?.projects).toEqual([])
    expect(cr?.sections[1]?.totalCents).toBe(0)
  })

  it('leaves a project with no value out of the total, not out of the count', () => {
    const [bd] = shownGroups(keyProjects(), filters({ words: 'northwind partners' }))
    expect(bd?.count).toBe(1)
    expect(bd?.totalCents).toBe(0)
  })

  it('finds a project wherever it is, and nothing without a list or an id', () => {
    const list = keyProjects()
    expect(allProjects(list)).toHaveLength(18)
    const last = allProjects(list).at(-1)
    expect(findProject(list, last?.id ?? '')?.company_name).toBe('Fabrikam Systems')
    expect(findProject(list, 'nobody')).toBeNull()
    expect(findProject(undefined, last?.id ?? '')).toBeNull()
    expect(findProject(list, null)).toBeNull()
  })
})

describe('a project as a row', () => {
  it('names the company, then the project and its place, with its marks in order', () => {
    const row = rowOf(
      strategyProject({
        new: true,
        talk_first: true,
        value_change_cents: 40_000_000,
        in_the_news: true,
      }),
    )
    expect(row.company).toBe('Northwind Traders')
    expect(row.project).toBe('Head office over two levels')
    expect(row.place).toBe('Melbourne')
    expect(row.marks.map((mark) => [mark.kind, mark.words])).toEqual([
      ['new', 'New'],
      ['talk-first', 'Talk first'],
      ['changed', 'Value +A$400K'],
      ['news', 'In the news'],
    ])
    expect(row.value).toBe('4200000.00')
    expect(row.rep).toBe('Jo Sample')
  })

  it("uses the deal's name for a deal with no company, and no second line for it", () => {
    const row = rowOf(strategyProject({ company_name: null, amount_cents: null }))
    expect(row.company).toBe('Head office over two levels')
    expect(row.project).toBeNull()
    expect(row.value).toBeNull()
  })

  it('shows Strategy by on Business development only, and the CR rep on Client relations', () => {
    const bd = rowOf(strategyProject())
    expect(bd.strategyBy).toBe('2026-12-29')
    expect(bd.contractBy).toBe('2027-03-12')
    const cr = rowOf(strategyProject({ group: 'cr', section: 'cr_now', cr_rep: SAM }))
    expect(cr.strategyBy).toBeNull()
    expect(cr.rep).toBe('Sam Sample')
  })

  it('marks a passed date before a moved one, and says how often it moved', () => {
    expect(rowOf(strategyProject({ date_passed: true, date_moved: true })).dateMark).toEqual({
      kind: 'passed',
      words: 'Date passed',
      about: 'strategy',
    })
    expect(rowOf(strategyProject({ date_moved: true, date_moves: 2 })).dateMark).toEqual({
      kind: 'moved',
      words: 'Moved twice',
      about: 'strategy',
    })
    expect(rowOf(strategyProject({ date_moved: true, date_moves: 3 })).dateMark?.words).toBe(
      'Moved 3 times',
    )
    expect(rowOf(strategyProject()).dateMark).toBeNull()
  })

  it('says which date the mark is about, so a card can show it', () => {
    // BD with a strategy date: the mark is about that date.
    expect(rowOf(strategyProject({ date_passed: true })).dateMark?.about).toBe('strategy')
    // Placed by its close date (Client relations, or BD with no strategy date): the contract date.
    const cr = strategyProject({
      group: 'cr',
      section: 'cr_now',
      date_kind: 'close',
      date_moved: true,
      date_moves: 2,
    })
    expect(rowOf(cr).dateMark?.about).toBe('contract')
    const noStrategy = strategyProject({ date_kind: 'close', strategy_on: null, date_passed: true })
    expect(rowOf(noStrategy).dateMark?.about).toBe('contract')
  })

  it('links my draft to Status updates, and carries the next action', () => {
    const row = rowOf(strategyProject({ my_draft: true }))
    expect(row.draftHref).toBe(UPDATES_PATH)
    expect(row.next).toEqual({
      text: 'Call the CFO after the board meets',
      due: '2026-12-23',
      owner: 'Jo Sample',
      late: false,
    })
    expect(rowOf(strategyProject({ next_action: null })).next).toBeNull()
    expect(rowOf(strategyProject()).draftHref).toBeNull()
  })
})

describe('HubSpot down', () => {
  const now = Date.parse('2026-12-21T09:00:00Z')

  it('says so when the copy is older than a missed morning copy, or there is none', () => {
    expect(copyIsStale('2026-12-21T06:00:00Z', 26, now)).toBe(false)
    expect(copyIsStale('2026-12-20T07:00:01Z', 26, now)).toBe(false)
    expect(copyIsStale('2026-12-20T06:59:59Z', 26, now)).toBe(true)
    expect(copyIsStale(null, 26, now)).toBe(true)
    expect(copyIsStale('not a time', 26, now)).toBe(true)
  })
})

describe("a project's place on the list, for its panel's Previous and Next", () => {
  it("follows the list's order: each group's sections, Business development first", () => {
    const list = keyProjects()
    expect(shownIds(list, NO_FILTERS)).toEqual(allProjects(list).map((project) => project.id))
  })

  it('follows the filters: only what the list shows', () => {
    const list = keyProjects()
    const mine = shownIds(list, filters({ who: 'mine' }))
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.length).toBeLessThan(list.count)
    expect(mine).toEqual(
      allProjects(list)
        .filter((project) => project.mine)
        .map((project) => project.id),
    )
  })

  it('says the place from 1, with no project before the first or after the last', () => {
    expect(stepsIn(['a', 'b', 'c'], 'a')).toEqual({ at: 1, of: 3, previous: null, next: 'b' })
    expect(stepsIn(['a', 'b', 'c'], 'b')).toEqual({ at: 2, of: 3, previous: 'a', next: 'c' })
    expect(stepsIn(['a', 'b', 'c'], 'c')).toEqual({ at: 3, of: 3, previous: 'b', next: null })
    expect(stepsIn(['a'], 'a')).toEqual({ at: 1, of: 1, previous: null, next: null })
  })

  it('has no place for a project the list does not show, or with none open', () => {
    expect(stepsIn(['a', 'b'], 'z')).toBeNull()
    expect(stepsIn(['a', 'b'], null)).toBeNull()
    expect(stepsIn([], 'a')).toBeNull()
  })
})
