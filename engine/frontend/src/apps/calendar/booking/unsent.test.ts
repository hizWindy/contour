/**
 * What is kept of a booking on its way (PLAN-V41 T1-2, choice 6, `unsent.ts`). A second copy of the
 * module is a second tab: each has its own name, and both read this browser's storage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOW } from '../fixtures'
import { THU_2, WED_10, WED_11, ZOOM_LINK } from './fixtures'
import type { Meeting } from './same-meeting'
import { fieldsFrom, type BookingStart } from './start'
import type * as Kept from './unsent'
import {
  dropUnsent,
  endOffers,
  forgetUnsent,
  heldBy,
  keepUnsent,
  markKept,
  onUnsentElsewhere,
  takenElsewhere,
  sweepUnsent,
  takeUnsent,
  THIS_TAB,
  unsentOf,
  type Unsent,
} from './unsent'

const JO = 'user-jo'
const SAM = 'user-sam'
const DAY_MS = 24 * 60 * 60_000
const START: BookingStart = { source: 'calendar', companyName: 'Northwind' }
/** Wednesday at 10 with one guest. */
const WED: Meeting = { booking: null, note: null, guest: '7001', at: Date.parse(WED_10) }
const THU: Meeting = { ...WED, at: Date.parse(THU_2) }

function one(changes: Partial<Unsent> = {}): Omit<Unsent, 'tab'> {
  return {
    key: 'key-1',
    start: START,
    fields: { ...fieldsFrom(START), title: 'Floor plans' },
    name: 'Northwind',
    when: 'Wed 9 Dec, 10:00 am',
    meeting: WED,
    state: 'going',
    at: Date.now(),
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

const due = (now: number) => (its: Unsent) => its.until <= now

/** Its moment was a second ago: its tab is closed, or it would have said more by now. */
const LEFT = 'left' as const
function kept(how: typeof LEFT | null, changes: Partial<Unsent> = {}): Omit<Unsent, 'tab'> {
  return one(how === LEFT ? { ...changes, until: Date.now() - 1000 } : changes)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) })
})

afterEach(() => {
  forgetUnsent()
  window.localStorage.clear()
})

describe('as a page opens', () => {
  const entries = (): string[] =>
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith('calendar.'))
      .sort()
  const keys = (entry: string): unknown[] =>
    (JSON.parse(window.localStorage.getItem(entry) ?? '[]') as { key: string }[]).map(
      (its) => its.key,
    )

  it('what is over a week old goes, whoever’s it is, and the rest stays', () => {
    const before = { at: Date.now() - 8 * DAY_MS }
    keepUnsent(JO, one({ key: 'jo-old', ...before }))
    keepUnsent(SAM, one({ key: 'sam-new' }))
    keepUnsent(SAM, one({ key: 'sam-old', ...before }))
    keepUnsent(null, one({ key: 'nobody-old', ...before }))
    markKept(JO, { ...one({ key: 'jo-mark', ...before }) })
    window.localStorage.setItem('calendar.view', 'table')
    window.localStorage.setItem('calendar.unsent-bookings-of-another-kind', '[]')
    sweepUnsent()
    expect(entries()).toEqual([
      'calendar.unsent-bookings-of-another-kind',
      `calendar.unsent-bookings.${SAM}`,
      'calendar.view',
    ])
    expect(keys(`calendar.unsent-bookings.${SAM}`)).toEqual(['sam-new'])
    expect(unsentOf(SAM)).toHaveLength(1)
  })

  it.each([
    ['not JSON', 'not json', []],
    ['another shape', '{"a":1}', []],
    ['one that doesn’t say when', '[{"key":"a"},null,7,{"key":"b","at":"Monday"}]', []],
    // A newer page may have written it: it can wait for that page, for its week.
    [
      'a shape it doesn’t know, with its moment',
      `[{"key":"a","at":${String(Date.parse(NOW))}}]`,
      ['a'],
    ],
  ])('%s', (_name, raw, stay) => {
    window.localStorage.setItem(`calendar.unsent-bookings.${JO}`, raw)
    sweepUnsent()
    expect(entries()).toEqual(stay.length > 0 ? [`calendar.unsent-bookings.${JO}`] : [])
    expect(keys(`calendar.unsent-bookings.${JO}`)).toEqual(stay)
  })

  it('nothing breaks in a browser that blocks storage', () => {
    keepUnsent(JO, one({ at: Date.now() - 8 * DAY_MS }))
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked')
    })
    expect(sweepUnsent).not.toThrow()
  })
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
    expect(unsentOf(JO).map((its) => its.key)).toEqual(['key-2'])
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
    // Counted from the press: a page that says it again doesn't start the week again.
    keepUnsent(JO, one({ key: 'old', at: Date.now() - 8 * DAY_MS }))
    expect(unsentOf(JO)).toEqual([])
    for (let index = 0; index < 12; index += 1) {
      keepUnsent(JO, one({ key: `key-${String(index)}`, at: Date.now() - 12 + index }))
    }
    expect(unsentOf(JO)).toHaveLength(10)
    expect(unsentOf(JO).some((its) => its.key === 'key-0')).toBe(false)
  })

  it('is a week’s at most in a browser that blocks storage too', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked')
    })
    keepUnsent(JO, one())
    expect(unsentOf(JO)).toHaveLength(1)
    vi.setSystemTime(Date.now() + 7 * DAY_MS)
    expect(unsentOf(JO)).toEqual([])
  })

  it.each([
    ['not JSON', 'not json'],
    ['another shape', '{"a":1}'],
    ['an old shape in the list', '[{"key":"key-1"},null,7]'],
    ['one that doesn’t say its meeting', JSON.stringify([{ ...one(), tab: 'a', meeting: 'Wed' }])],
    ['one that doesn’t say where it stands', JSON.stringify([{ ...one(), tab: 'a', state: '' }])],
    ['one that doesn’t say when', JSON.stringify([{ ...one(), tab: 'a', at: null }])],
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

describe('another card for the same meeting', () => {
  it.each<[string, typeof LEFT | null, Partial<Unsent>, Meeting, ReturnType<typeof heldBy>]>([
    ['is held back while the first is booked', null, {}, WED, { inCalendar: false, here: true }],
    ['isn’t, for another time', null, {}, THU, null],
    ['isn’t, once the first one’s tab is closed', LEFT, {}, WED, null],
    ['isn’t, while the first only waits for a person', null, { state: 'waiting' }, WED, null],
    ['isn’t, when it is that very card again', null, { key: 'key-2' }, WED, null],
  ])('%s', (_name, how, changes, meeting, expected) => {
    keepUnsent(JO, kept(how, changes))
    expect(heldBy(JO, 'key-2', meeting)).toEqual(expected)
    // Another person on this computer has meetings of their own.
    expect(heldBy(SAM, 'key-2', meeting)).toBeNull()
  })

  it('is held back while the server keeps the first, and nothing typed stays here', async () => {
    keepUnsent(JO, one())
    markKept(JO, one())
    expect(heldBy(JO, 'key-2', WED)).toEqual({ inCalendar: true, here: true })
    const other = await anotherTab()
    expect(other.heldBy(JO, 'key-2', WED)).toEqual({ inCalendar: true, here: false })
    // It waits in Calendar, so no tab ever offers it.
    expect(unsentOf(JO)).toEqual([])
    expect(other.takeUnsent(JO, () => true)).toEqual([])
    expect(window.localStorage.getItem(`calendar.unsent-bookings.${JO}`)).not.toContain(
      'Floor plans',
    )
  })

  it.each<[string, typeof LEFT | null, Partial<Unsent>, boolean]>([
    ['one left by a closed tab', LEFT, {}, true],
    ['one that waits to be fixed', null, { state: 'waiting' }, true],
    ['one that a tab is about to send: the server answers it', null, {}, false],
    ['one that was sent: its own key finds out', LEFT, { sent: SENT }, false],
    ['one for another time', LEFT, { meeting: THU }, false],
  ])('once it is booked, ends the offer of: %s', async (_name, how, changes, ends) => {
    const other = await anotherTab()
    other.keepUnsent(JO, kept(how, changes))
    endOffers(JO, 'key-2', WED)
    expect(unsentOf(JO)).toHaveLength(ends ? 0 : 1)
    // The tab that shows it hears that it isn't its own any more.
    expect(other.takenElsewhere(JO, 'key-1')).toBe(ends)
  })

  it('ends one that another tab has offered already, and never the booked card’s own', async () => {
    const other = await anotherTab()
    other.keepUnsent(JO, kept(LEFT))
    other.keepUnsent(JO, kept(LEFT, { key: 'key-2' }))
    expect(other.takeUnsent(JO, () => true)).toHaveLength(2)
    endOffers(JO, 'key-2', WED)
    expect(other.takenElsewhere(JO, 'key-1')).toBe(true)
    expect(other.takenElsewhere(JO, 'key-2')).toBe(false)
  })
})

describe('takenElsewhere', () => {
  it('is no for one that was cleared away: the booking still goes, as the person was told', () => {
    keepUnsent(JO, one())
    window.localStorage.clear()
    expect(takenElsewhere(JO, 'key-1')).toBe(false)
  })
})
