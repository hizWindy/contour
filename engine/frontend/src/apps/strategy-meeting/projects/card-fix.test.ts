/**
 * A card's one button and what its form sends (PLAN-V40 T6-5, choices 45 and 46), as plain rules.
 * The page's own tests are `cards.test.tsx`. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import type { StrategyCard, StrategyProject } from '@/api/hooks/strategy-projects'
import { backOf, editOf, fixOf, onlyOf, peopleOf, repToStart, type CardChange } from './card-fix'
import { ALEX, JO, keyProjects, KIM, SAM } from './fixtures'
import { allProjects } from './model'

const ALL = { companies: true, callPrep: true }
const rows = allProjects(keyProjects())

function project(company: string, change: Partial<StrategyProject> = {}): StrategyProject {
  const found = rows.find((row) => row.company_name === company)
  if (!found) throw new Error(`no ${company}`)
  return { ...found, can_change: true, ...change }
}

function card(
  of: StrategyProject,
  kinds: StrategyCard['reasons'][number]['kind'][],
  change: Partial<StrategyCard> = {},
): StrategyCard {
  return {
    project_id: of.id,
    company_name: of.company_name,
    deal_name: of.deal_name,
    group: of.group,
    section: of.section,
    reasons: kinds.map((kind) => ({ kind, words: kind, source: 'Contour HQ' })),
    ask: null,
    question: null,
    company_key: '7003',
    update_version: 0,
    ...change,
  }
}

describe("a card's one button", () => {
  const acme = project('Acme Software')
  const contoso = project('Contoso Media')

  it('follows the first reason only', () => {
    expect(fixOf(card(acme, ['date_passed', 'late_action']), acme, ALL)).toEqual({
      kind: 'date',
      field: 'strategy_on',
      label: 'Strategy by',
    })
    expect(fixOf(card(acme, ['quiet', 'date_passed']), acme, ALL)).toEqual({
      kind: 'prep',
      href: '/companies/7003?prep=1',
    })
    expect(fixOf(card(acme, ['late_action']), acme, ALL)).toEqual({
      kind: 'action',
      href: '/strategy-meeting/actions?view=everyone&q=Acme+Software',
    })
    expect(fixOf(card(acme, ['no_next_action']), acme, ALL)).toEqual({ kind: 'next_action' })
    expect(fixOf(card(acme, ['moved', 'date_passed']), acme, ALL)).toBeNull()
    expect(fixOf(card(acme, ['put_first', 'quiet']), acme, ALL)).toBeNull()
    expect(fixOf(card(acme, []), acme, ALL)).toBeNull()
  })

  it("names the date as the row's is: Contract by on Client relations", () => {
    expect(fixOf(card(contoso, ['date_passed']), contoso, ALL)).toEqual({
      kind: 'date',
      field: 'close_on',
      label: 'Contract by',
    })
  })

  it('is only for someone who may change the project, and never a Viewer', () => {
    const theirs = project('Acme Software', { can_change: false })
    expect(fixOf(card(theirs, ['date_passed']), theirs, ALL)).toBeNull()
    expect(fixOf(card(acme, ['date_passed']), acme, ALL, true)).toBeNull()
    expect(fixOf(card(acme, ['date_passed']), null, ALL)).toBeNull()
  })

  it('has Prep a call only with the company in HubSpot and both Companies ticks', () => {
    const quiet = card(acme, ['quiet'])
    expect(fixOf({ ...quiet, company_key: null }, acme, ALL)).toBeNull()
    expect(fixOf(quiet, acme, { companies: true, callPrep: false })).toBeNull()
    expect(fixOf(quiet, acme, { companies: false, callPrep: true })).toBeNull()
  })

  it('searches Actions by the deal when the project has no company', () => {
    const lone = card(acme, ['late_action'], { company_name: null })
    expect(fixOf(lone, acme, ALL)).toEqual({
      kind: 'action',
      href: '/strategy-meeting/actions?view=everyone&q=Refit+of+level+9',
    })
  })
})

describe("what a card's form sends", () => {
  const strategy: CardChange = {
    kind: 'date',
    field: 'strategy_on',
    label: 'Strategy by',
    on: '2027-01-15',
  }
  const close: CardChange = {
    kind: 'date',
    field: 'close_on',
    label: 'Contract by',
    on: '2027-02-10',
  }
  const next: CardChange = {
    kind: 'next_action',
    what: ' Call their COO ',
    dueOn: null,
    ownerId: KIM.account_id,
  }

  it('names its one field for the check and the save', () => {
    expect([onlyOf(strategy), onlyOf(close), onlyOf(next)]).toEqual([
      'strategy_on',
      'close_date',
      'next_action',
    ])
  })

  it('puts that field on the update, and takes it off again', () => {
    expect(editOf(strategy)).toEqual({ fields: { strategy_on: '2027-01-15' } })
    expect(backOf(strategy)).toEqual({ undo_fields: ['strategy_on'] })
    expect(editOf(close)).toEqual({ fields: { close_on: '2027-02-10' } })
    expect(backOf(close)).toEqual({ undo_fields: ['close_date'] })
    expect(editOf(next)).toEqual({
      next_action: { what: 'Call their COO', due_on: null, owner_id: KIM.account_id },
    })
    expect(backOf(next)).toEqual({ next_action: null })
  })
})

describe('who a next action can go to', () => {
  it("starts with the project's rep, as its group's list names them", () => {
    expect(repToStart(project('Acme Software'))).toEqual(ALEX)
    expect(repToStart(project('Contoso Media'))).toEqual(SAM)
    expect(repToStart(project('Contoso Media', { cr_rep: null }))).toBeNull()
    expect(repToStart(null)).toBeNull()
  })

  it('lists everyone who owns a key project once, by name, and whoever is always there', () => {
    const pat = { id: 'a0000000-0000-4000-8000-000000000009', name: 'Pat Sample' }
    expect(peopleOf(rows, [pat, JO, null]).map((person) => person.name)).toEqual([
      'Alex Sample',
      'Jo Sample',
      'Kim Sample',
      'Pat Sample',
      'Sam Sample',
    ])
    // A rep with no Contour HQ account can't be picked.
    const noAccount = project('Acme Software', {
      bd_rep: { account_id: null, name: 'Lee Sample' },
      cr_rep: null,
    })
    expect(peopleOf([noAccount])).toEqual([])
  })
})
