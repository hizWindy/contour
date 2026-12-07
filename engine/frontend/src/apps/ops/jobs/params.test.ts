/**
 * The Jobs list's address (PLAN-V35 T4-3): every filter read and written under the API's own
 * names, so each of Reporting's links opens the right list; what can't be read is ignored; and
 * deleted jobs are asked for only by an Admin.
 */
import { describe, expect, it } from 'vitest'
import {
  cleared,
  day,
  hasExtras,
  isFiltered,
  jobsHref,
  listQuery,
  NO_STATE,
  PAGE_SIZE,
  readJobs,
  withoutExtras,
  writeJobs,
} from './params'

const JOB = '70000000-0000-4000-8000-000000000001'
const MANAGER = '11111111-2222-4333-8444-555555555555'

function read(search: string) {
  return readJobs(new URLSearchParams(search))
}

describe('the list in the address', () => {
  it('reads nothing as every job, soonest handover first', () => {
    expect(read('')).toEqual(NO_STATE)
    expect(writeJobs(NO_STATE).toString()).toBe('')
    expect(isFiltered(NO_STATE)).toBe(false)
  })

  it('reads each of the Ops report links as the list the server would give', () => {
    // "Jobs on time".
    expect(listQuery(read('open=true&late=false'), false)).toEqual({
      limit: PAGE_SIZE,
      offset: 0,
      open: true,
      late: false,
    })
    // "Jobs over budget".
    expect(listQuery(read('open=true&over_budget=true'), false)).toMatchObject({
      open: true,
      over_budget: true,
    })
    // "Variations waiting".
    expect(listQuery(read('variations_waiting=true'), false)).toMatchObject({
      variations_waiting: true,
    })
    // "Handovers this month".
    expect(listQuery(read('handover_from=2026-12-01&handover_to=2026-12-31'), false)).toMatchObject(
      { handover_from: '2026-12-01', handover_to: '2026-12-31' },
    )
    // A bar of "Jobs by stage".
    expect(listQuery(read('stage=on_site'), false)).toMatchObject({ stage: ['on_site'] })
  })

  it('reads every part, and writes it back the same', () => {
    const search =
      `stage=ordering&stage=on_site&manager_id=${MANAGER}&open=true&late=true&over_budget=false` +
      '&variations_waiting=true&handover_from=2026-12-01&handover_to=2026-12-31&company_id=9001' +
      `&q=north&sort=client&include_deleted=true&page=3&job=${JOB}&add=1`
    const state = read(search)
    expect(state).toEqual({
      stages: ['ordering', 'on_site'],
      manager: MANAGER,
      unassigned: false,
      late: true,
      overBudget: false,
      open: true,
      variationsWaiting: true,
      handoverFrom: '2026-12-01',
      handoverTo: '2026-12-31',
      company: '9001',
      q: 'north',
      sort: 'client',
      deleted: true,
      page: 2,
      job: JOB,
      add: true,
    })
    expect(writeJobs(state).toString()).toBe(search)
  })

  it('ignores what it cannot read, so a bad link still opens the page', () => {
    expect(
      read(
        'stage=painting&manager_id=jo&late=maybe&open=1&over_budget=yes&handover_from=2026-02-31' +
          '&handover_to=soon&company_id=a%20b!&sort=oldest&page=-2&job=12&add=yes&include_deleted=1',
      ),
    ).toEqual(NO_STATE)
  })

  it('puts the stages in their own order, each once', () => {
    expect(read('stage=done&stage=ordering&stage=done').stages).toEqual(['ordering', 'done'])
  })

  it('lets a project manager win over "no project manager yet"', () => {
    expect(read(`manager_id=${MANAGER}&unassigned=true`)).toMatchObject({
      manager: MANAGER,
      unassigned: false,
    })
    expect(read('unassigned=true').unassigned).toBe(true)
    expect(listQuery(read('unassigned=true'), false)).toMatchObject({ unassigned: true })
  })

  it('keeps 100 characters of the words, as the route takes', () => {
    expect(read(`q=${'n'.repeat(300)}`).q).toHaveLength(100)
    expect(listQuery(read('q=%20north%20'), false).q).toBe('north')
  })

  it('knows a real day from one that is not', () => {
    expect(day('2026-12-07')).toBe('2026-12-07')
    expect(day('2028-02-29')).toBe('2028-02-29')
    expect(day('2026-02-29')).toBeNull()
    expect(day('2026-13-01')).toBeNull()
    expect(day('7 Dec 2026')).toBeNull()
    expect(day(null)).toBeNull()
  })
})

describe('the query the API takes', () => {
  it('asks for a page by its offset', () => {
    expect(listQuery(read('page=3'), false)).toEqual({ limit: PAGE_SIZE, offset: PAGE_SIZE * 2 })
  })

  it('asks for deleted jobs only for an Admin', () => {
    expect(listQuery(read('include_deleted=true'), true).include_deleted).toBe(true)
    expect(listQuery(read('include_deleted=true'), false)).not.toHaveProperty('include_deleted')
  })

  it('leaves the default order out', () => {
    expect(listQuery(read('sort=handover'), false)).not.toHaveProperty('sort')
    expect(listQuery(read('sort=newest'), false).sort).toBe('newest')
  })
})

describe('filters', () => {
  it('counts the words and each filter, but not the order, the page or the open job', () => {
    expect(isFiltered(read('q=north'))).toBe(true)
    expect(isFiltered(read('late=false'))).toBe(true)
    expect(isFiltered(read('stage=done'))).toBe(true)
    expect(isFiltered(read('company_id=9001'))).toBe(true)
    expect(isFiltered(read(`sort=client&page=2&job=${JOB}&include_deleted=true`))).toBe(false)
  })

  it('clears every filter, and keeps the order, deleted jobs and the open job', () => {
    const state = read(
      `stage=done&late=true&q=north&sort=client&page=4&job=${JOB}&include_deleted=true`,
    )
    expect(cleared(state)).toEqual({ ...NO_STATE, sort: 'client', deleted: true, job: JOB })
  })

  it('names the filters that have no control, and lets them go on their own', () => {
    expect(hasExtras(read('late=true&over_budget=true'))).toBe(false)
    const state = read(
      'late=true&over_budget=false&variations_waiting=false&company_id=9001&handover_to=2026-12-31&page=2',
    )
    expect(hasExtras(state)).toBe(true)
    expect(withoutExtras(state)).toEqual({ ...NO_STATE, late: true })
  })
})

describe("a list's own address", () => {
  it('is the Jobs page, with only what differs from every job', () => {
    expect(jobsHref()).toBe('/ops/jobs')
    expect(jobsHref({ late: true, open: true })).toBe('/ops/jobs?open=true&late=true')
    expect(jobsHref({ job: JOB })).toBe(`/ops/jobs?job=${JOB}`)
  })
})
