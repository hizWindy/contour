/**
 * The Card coding page's address (PLAN-V35 T3-4): each of the server's links is read as it was
 * written, an unknown value gets the default, and only what the server would take is sent.
 */
import { describe, expect, it } from 'vitest'
import { cardQuery, isFiltered, NO_FILTERS, readCard, writeCard } from './address'

const STATEMENT = 'cccccccc-0000-4000-8000-000000000001'
const LINE = 'dddddddd-0000-4000-8000-000000000001'

function read(search: string) {
  return readCard(new URLSearchParams(search))
}

describe("the Card coding page's address", () => {
  it('starts with no month, no filter, the oldest first and the first page', () => {
    const address = read('')
    expect(address).toEqual({
      month: null,
      statement: null,
      statuses: [],
      account: null,
      cardHolder: null,
      suggestion: null,
      receipt: null,
      q: '',
      sort: 'oldest',
      page: 1,
      line: null,
      load: null,
    })
    expect(isFiltered(address)).toBe(false)
    expect(cardQuery(address, '2026-11')).toEqual({ month: '2026-11', limit: 50, offset: 0 })
    // With no month known yet, none is sent.
    expect(cardQuery(address, null)).toEqual({ limit: 50, offset: 0 })
  })

  it.each([
    // The server's own links (`apps/finance/links.py`, `apps/dashboards/card_coding.py`).
    ['month=2026-11&status=to_code', { month: '2026-11', status: ['to_code'] }],
    ['month=2026-11&status=coded', { month: '2026-11', status: ['coded'] }],
    ['month=2026-11&status=exported', { month: '2026-11', status: ['exported'] }],
    ['month=2026-11&receipt=missing', { month: '2026-11', receipt: 'missing' }],
    ['month=2026-11&account=6-1200', { month: '2026-11', account: '6-1200' }],
    ['month=2026-11', { month: '2026-11' }],
  ])('reads the link "%s" as the filter the server counted', (search, wanted) => {
    const address = read(search)
    expect(cardQuery(address, address.month)).toEqual({ ...wanted, limit: 50, offset: 0 })
  })

  it('reads every filter by the name the server uses', () => {
    const address = read(
      `month=2026-11&statement=${STATEMENT}&status=exported&status=to_code&account=6-1200&card_holder=Jo+Sample&suggestion=sure&receipt=attached&q=+taxi+&sort=newest&page=3&line=${LINE}&load=accounts`,
    )
    expect(address).toEqual({
      month: '2026-11',
      statement: STATEMENT,
      // In the steps' own order, whatever the address's.
      statuses: ['to_code', 'exported'],
      account: '6-1200',
      cardHolder: 'Jo Sample',
      suggestion: 'sure',
      receipt: 'attached',
      q: 'taxi',
      sort: 'newest',
      page: 3,
      line: LINE,
      load: 'accounts',
    })
    expect(isFiltered(address)).toBe(true)
    expect(cardQuery(address, '2026-11')).toEqual({
      month: '2026-11',
      statement: STATEMENT,
      status: ['to_code', 'exported'],
      account: '6-1200',
      card_holder: 'Jo Sample',
      suggestion: 'sure',
      receipt: 'attached',
      q: 'taxi',
      sort: 'newest',
      limit: 50,
      offset: 100,
    })
  })

  it('gives the default for anything the server would refuse', () => {
    const address = read(
      `month=2026-13&statement=nope&status=paid&account=${'9'.repeat(21)}&card_holder=${'a'.repeat(81)}&suggestion=maybe&receipt=lost&q=${'q'.repeat(121)}&sort=random&page=0&line=1&load=everything`,
    )
    expect(address).toEqual(read(''))
    expect(read('month=1999-11').month).toBeNull()
    expect(read('page=-2').page).toBe(1)
    expect(read('page=two').page).toBe(1)
    expect(read('q=%00').q).toBe('')
  })

  it('writes only what differs from the default, and keeps what it does not know', () => {
    const start = new URLSearchParams('month=2026-11&utm=mail')
    const next = writeCard(start, {
      statuses: ['coded', 'to_code'],
      cardHolder: 'Jo Sample',
      sort: 'biggest',
      page: 2,
    })
    expect(next.getAll('status')).toEqual(['to_code', 'coded'])
    expect(next.get('card_holder')).toBe('Jo Sample')
    expect(next.get('sort')).toBe('biggest')
    expect(next.get('page')).toBe('2')
    expect(next.get('utm')).toBe('mail')

    const plain = writeCard(next, { ...NO_FILTERS, sort: 'oldest' })
    expect(plain.toString()).toBe('month=2026-11&utm=mail')
    // The address it was given is left as it was.
    expect(start.toString()).toBe('month=2026-11&utm=mail')
  })

  it('opens a line or a sheet, and closes it again', () => {
    const open = writeCard(new URLSearchParams('month=2026-11&status=to_code'), { line: LINE })
    expect(open.toString()).toBe(`month=2026-11&status=to_code&line=${LINE}`)
    expect(writeCard(open, { line: null }).toString()).toBe('month=2026-11&status=to_code')
    expect(writeCard(new URLSearchParams(), { load: 'statement' }).toString()).toBe(
      'load=statement',
    )
  })

  it('does not count the month, the order, the page or an open panel as a filter', () => {
    expect(isFiltered(read(`month=2026-11&sort=newest&page=4&line=${LINE}&load=statement`))).toBe(
      false,
    )
    for (const search of [
      `statement=${STATEMENT}`,
      'status=coded',
      'account=6-1200',
      'card_holder=Jo',
      'suggestion=none',
      'receipt=missing',
      'q=taxi',
    ]) {
      expect(isFiltered(read(search)), search).toBe(true)
    }
  })
})
