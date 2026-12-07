/**
 * Finance's addresses (PLAN-V35 T2-3): every link the server makes for Today and Reporting opens
 * the approver's list with the filter its number counted (`backend/apps/finance/links.py`), and
 * an address that asks for something unknown gets the default.
 */
import { describe, expect, it } from 'vitest'
import {
  approveQuery,
  isFiltered,
  myClaimsQuery,
  NO_FILTERS,
  readApprove,
  readMyClaims,
  writeApprove,
  writeMyClaims,
} from './address'

const CLAIM = 'aaaaaaaa-0000-4000-8000-000000000001'
const PERSON = '11111111-2222-3333-4444-555555555555'

/** What the server is asked, from an address as a link writes it. */
const asked = (search: string) => approveQuery(readApprove(new URLSearchParams(search)))
const PAGE = { limit: 25, offset: 0 }

describe('the approver’s list, from a link', () => {
  it.each([
    // Reporting's cards (`apps/dashboards/claims.py` `kpi_links`).
    ['?status=paid&paid_days=30', { status: ['paid'], paid_days: 30 }],
    ['?status=sent&status=approved', { status: ['sent', 'approved'] }],
    ['?status=paid&paid_month=2026-12', { status: ['paid'], paid_month: '2026-12' }],
    ['?flag=any&status=sent&status=approved', { status: ['sent', 'approved'], flag: 'any' }],
    // Money waiting by age, as `urlencode` writes "8+".
    ['?status=sent&status=approved&age=0-2', { status: ['sent', 'approved'], age: '0-2' }],
    ['?status=sent&status=approved&age=3-7', { status: ['sent', 'approved'], age: '3-7' }],
    ['?status=sent&status=approved&age=8%2B', { status: ['sent', 'approved'], age: '8+' }],
    // Spend by category.
    [
      '?category=travel&month=2026-12&status=sent&status=approved&status=paid',
      { status: ['sent', 'approved', 'paid'], category: 'travel', month: '2026-12' },
    ],
    // Today's "4 claims to approve".
    ['?status=sent', { status: ['sent'] }],
    // No filter: every step, as on the server.
    ['', {}],
  ])('%s asks the server for the same filter', (search, query) => {
    expect(asked(search)).toEqual({ ...query, ...PAGE })
  })

  it('reads "8+" typed by hand, where the plus arrives as a space', () => {
    expect(readApprove(new URLSearchParams('?age=8+')).age).toBe('8+')
    expect(readApprove(new URLSearchParams('?age=8%2B')).age).toBe('8+')
    // And writes it so that it reads back the same.
    const written = writeApprove(new URLSearchParams(), { age: '8+' }).toString()
    expect(written).toBe('age=8%2B')
    expect(readApprove(new URLSearchParams(written)).age).toBe('8+')
  })

  it('opens one claim, and keeps the filters beside it', () => {
    const address = readApprove(new URLSearchParams(`?status=sent&claim=${CLAIM}`))
    expect(address.claim).toBe(CLAIM)
    expect(address.statuses).toEqual(['sent'])
    // The open claim is the page's own: the server isn't asked for it as a filter.
    expect(asked(`?claim=${CLAIM}`)).toEqual(PAGE)
  })

  it('drops what the server would refuse, never an error', () => {
    const address = readApprove(
      new URLSearchParams(
        '?status=nope&status=paid&person=me&category=Bad Key&flag=red&month=2026-13' +
          '&paid_month=dec&paid_days=0&age=9&sort=sideways&page=-2&claim=1',
      ),
    )
    expect(address).toEqual({
      statuses: ['paid'],
      person: null,
      category: null,
      flag: null,
      month: null,
      paidMonth: null,
      paidDays: null,
      age: null,
      sort: 'oldest',
      page: 1,
      claim: null,
    })
    expect(readApprove(new URLSearchParams('?paid_days=367')).paidDays).toBeNull()
    expect(readApprove(new URLSearchParams('?paid_days=366')).paidDays).toBe(366)
  })

  it('keeps the steps in their own order, each once', () => {
    expect(
      readApprove(new URLSearchParams('?status=paid&status=sent&status=paid')).statuses,
    ).toEqual(['sent', 'paid'])
  })

  it('writes the server’s own names, and leaves a default out', () => {
    const written = writeApprove(new URLSearchParams('?other=kept'), {
      statuses: ['approved', 'sent'],
      person: PERSON,
      flag: 'no_receipt',
      paidDays: 30,
      sort: 'newest',
      page: 3,
    })
    expect(written.toString()).toBe(
      `other=kept&status=sent&status=approved&person=${PERSON}&flag=no_receipt&paid_days=30&sort=newest&page=3`,
    )
    expect(writeApprove(written, { ...NO_FILTERS, sort: 'oldest' }).toString()).toBe('other=kept')
    expect(asked(`?${written.toString()}`)).toMatchObject({ sort: 'newest', offset: 50 })
  })

  it('knows a filtered list from the whole one', () => {
    expect(isFiltered(readApprove(new URLSearchParams('')))).toBe(false)
    expect(isFiltered(readApprove(new URLSearchParams('?sort=newest&page=2')))).toBe(false)
    expect(isFiltered(readApprove(new URLSearchParams('?age=3-7')))).toBe(true)
    expect(isFiltered(readApprove(new URLSearchParams('?paid_days=30')))).toBe(true)
  })
})

describe('My claims', () => {
  it('reads the step, the page, the open claim and the form', () => {
    expect(readMyClaims(new URLSearchParams(`?status=sent_back&page=2&claim=${CLAIM}`))).toEqual({
      status: 'sent_back',
      page: 2,
      claim: CLAIM,
      form: false,
    })
    expect(readMyClaims(new URLSearchParams('?new=1')).form).toBe(true)
    expect(readMyClaims(new URLSearchParams('?status=every&claim=x&new=yes'))).toEqual({
      status: null,
      page: 1,
      claim: null,
      form: false,
    })
  })

  it('asks the server for a page of one step', () => {
    expect(myClaimsQuery(readMyClaims(new URLSearchParams('?status=paid&page=3')))).toEqual({
      status: 'paid',
      limit: 25,
      offset: 50,
    })
    expect(myClaimsQuery(readMyClaims(new URLSearchParams('')))).toEqual({ limit: 25, offset: 0 })
  })

  it('writes only what isn’t the default', () => {
    const open = writeMyClaims(new URLSearchParams('?status=sent'), { claim: CLAIM })
    expect(open.toString()).toBe(`status=sent&claim=${CLAIM}`)
    expect(writeMyClaims(open, { claim: null, status: null }).toString()).toBe('')
    expect(writeMyClaims(new URLSearchParams(), { form: true }).toString()).toBe('new=1')
  })
})
