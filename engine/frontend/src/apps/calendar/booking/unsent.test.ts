/**
 * What is kept of a booking on its way (PLAN-V41 T1-2, choice 6, `unsent.ts`). A second copy of the
 * module is a second tab: each has its own name, and both read this browser's storage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOW } from '../fixtures'
import { WED_10, WED_11, ZOOM_LINK } from './fixtures'
import { fieldsFrom, type BookingStart } from './start'
import type * as Kept from './unsent'
import {
  dropUnsent,
  forgetUnsent,
  keepUnsent,
  onUnsentElsewhere,
  takenElsewhere,
  takeUnsent,
  THIS_TAB,
  unsentOf,
  type Unsent,
} from './unsent'

const JO = 'user-jo'
const SAM = 'user-sam'
const DAY_MS = 24 * 60 * 60_000
const START: BookingStart = { source: 'calendar', companyName: 'Northwind' }

function one(changes: Partial<Unsent> = {}): Omit<Unsent, 'tab'> {
  return {
    key: 'key-1',
    start: START,
    fields: { ...fieldsFrom(START), title: 'Floor plans' },
    name: 'Northwind',
    when: 'Wed 9 Dec, 10:00 am',
    until: Date.now() + 5000,
    sent: null,
    ...changes,
  }
}

const SENT: Unsent['sent'] = {
  kind: 'book',
  body: {
    send_key: 'key-1',
    source: 'calendar',
    title: 'Floor plans',
    starts_at: WED_10,
    ends_at: WED_11,
    place_kind: 'online',
  },
}

/** Another tab of the same browser. */
async function anotherTab(): Promise<typeof Kept> {
  vi.resetModules()
  return import('./unsent')
}

const due = (now: number) => (kept: Unsent) => kept.until <= now

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) })
})

afterEach(() => {
  forgetUnsent()
  window.localStorage.clear()
})

describe('what is kept', () => {
  it('is everything that was typed, with its key and its moment', () => {
    keepUnsent(JO, one())
    expect(unsentOf(JO)).toEqual([{ ...one(), tab: THIS_TAB }])
  })

  it('the same key again replaces it', () => {
    keepUnsent(JO, one())
    keepUnsent(JO, one({ until: Date.now() + 15_000, name: 'Sample Labs' }))
    expect(unsentOf(JO)).toHaveLength(1)
    expect(unsentOf(JO)[0]).toMatchObject({ name: 'Sample Labs', until: Date.now() + 15_000 })
  })

  it('is gone once the server has it', () => {
    keepUnsent(JO, one())
    keepUnsent(JO, one({ key: 'key-2' }))
    dropUnsent(JO, 'key-1')
    expect(unsentOf(JO).map((kept) => kept.key)).toEqual(['key-2'])
  })

  it('is each person’s own: on a shared computer nobody is offered a colleague’s', () => {
    keepUnsent(JO, one())
    expect(unsentOf(SAM)).toEqual([])
    expect(unsentOf(null)).toEqual([])
    expect(takeUnsent(SAM, () => true)).toEqual([])
    expect(unsentOf(JO)).toHaveLength(1)
  })

  it('never holds a guest’s email', () => {
    keepUnsent(JO, one())
    const all = Object.entries(window.localStorage).flat().join(' ')
    expect(all).toContain('Floor plans')
    expect(all).not.toContain('@')
  })

  it('is a week’s at most, and the newest 10', () => {
    keepUnsent(JO, one({ key: 'old', until: Date.now() - 8 * DAY_MS }))
    expect(unsentOf(JO)).toEqual([])
    for (let index = 0; index < 12; index += 1) {
      keepUnsent(JO, one({ key: `key-${String(index)}`, until: Date.now() + index }))
    }
    expect(unsentOf(JO)).toHaveLength(10)
    expect(unsentOf(JO).some((kept) => kept.key === 'key-0')).toBe(false)
  })

  it.each([
    ['not JSON', 'not json'],
    ['another shape', '{"a":1}'],
    ['an old shape in the list', '[{"key":"key-1"},null,7]'],
  ])('reads %s as nothing', (_name, raw) => {
    window.localStorage.setItem(`calendar.unsent-bookings.${JO}`, raw)
    expect(unsentOf(JO)).toEqual([])
  })

  it('of an online meeting is its platform, its link and what it’s about too', () => {
    const fields = {
      ...fieldsFrom({ ...START, onlineWith: 'zoom', about: 'The two test fits' }),
      links: { zoom: ZOOM_LINK },
      aboutInInvite: true,
    }
    keepUnsent(JO, one({ fields }))
    expect(unsentOf(JO)[0]?.fields).toEqual(fields)
  })

  it('by a page from before an online meeting had a platform still opens as a whole card', () => {
    // A browser tab from before the deploy kept a card with none of the newer parts.
    const old: Partial<Unsent['fields']> = { ...one().fields }
    for (const part of ['onlineWith', 'links', 'about', 'aboutInInvite'] as const) delete old[part]
    keepUnsent(JO, one({ fields: old as Unsent['fields'] }))
    expect(window.localStorage.getItem(`calendar.unsent-bookings.${JO}`)).not.toContain('links')
    expect(unsentOf(JO)[0]?.fields).toEqual({
      ...fieldsFrom(START),
      title: 'Floor plans',
      onlineWith: null,
      links: {},
      about: null,
      aboutInInvite: false,
    })
  })

  it('stays in the page when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked')
    })
    keepUnsent(JO, one())
    expect(unsentOf(JO)).toHaveLength(1)
    dropUnsent(JO, 'key-1')
    expect(unsentOf(JO)).toEqual([])
  })
})

describe('another tab', () => {
  it('sees it, and takes it up once its moment is over', async () => {
    keepUnsent(JO, one())
    const other = await anotherTab()
    expect(other.THIS_TAB).not.toBe(THIS_TAB)
    expect(other.takeUnsent(JO, due(Date.now()))).toEqual([])
    expect(takenElsewhere(JO, 'key-1')).toBe(false)

    const after = Date.now() + 5000
    expect(other.takeUnsent(JO, due(after))).toEqual([{ ...one(), tab: THIS_TAB }])
    // Once: no tab is offered it again, and this one knows that it isn't its own any more.
    expect(other.takeUnsent(JO, due(after))).toEqual([])
    expect(takeUnsent(JO, due(after))).toEqual([])
    expect(takenElsewhere(JO, 'key-1')).toBe(true)
  })

  it('leaves nothing that was typed behind once it is offered', async () => {
    keepUnsent(JO, one())
    const other = await anotherTab()
    other.takeUnsent(JO, () => true)
    expect(window.localStorage.getItem(`calendar.unsent-bookings.${JO}`)).not.toContain(
      'Floor plans',
    )
  })

  it('keeps what was sent, until somebody knows how it ended', async () => {
    keepUnsent(JO, one({ sent: SENT }))
    const other = await anotherTab()
    expect(other.takeUnsent(JO, () => true)).toHaveLength(1)
    expect(other.unsentOf(JO)).toEqual([{ ...one({ sent: SENT }), tab: other.THIS_TAB }])
  })

  it('is heard when it changes the list, and nothing else is', () => {
    const look = vi.fn()
    const stop = onUnsentElsewhere(look)
    const tell = (key: string | null): void => {
      window.dispatchEvent(new StorageEvent('storage', { key }))
    }
    tell(`calendar.unsent-bookings.${JO}`)
    expect(look).toHaveBeenCalledTimes(1)
    tell('something-else')
    expect(look).toHaveBeenCalledTimes(1)
    // Everything was cleared.
    tell(null)
    expect(look).toHaveBeenCalledTimes(2)
    stop()
    tell(`calendar.unsent-bookings.${JO}`)
    expect(look).toHaveBeenCalledTimes(2)
  })
})

describe('takenElsewhere', () => {
  it('is no for one that was cleared away: the booking still goes, as the person was told', () => {
    keepUnsent(JO, one())
    window.localStorage.clear()
    expect(takenElsewhere(JO, 'key-1')).toBe(false)
  })
})
