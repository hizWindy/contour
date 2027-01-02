/**
 * The layout of my last visit to Today (PLAN-V41 T1-4): what the browser keeps of it, for whom, and
 * the loading shape it gives the next visit. jsdom draws no layout, so the heights here are made
 * up; `scripts/today-page.js` checks in a real browser that no tile moves when Today answers.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { Today } from '@/api/types'
import { signedInAs } from '@/apps/research/test-reports'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { bentoDay, meeting, TEST_NOW, today, waitingItem } from './fixtures'
import TodayPage from './index'
import { lastShapeOf, parseShape, usualShape, visitorOf } from './last-shape'

const TODAY = '/api/v1/companies/assistant/today'
const KEY = 'assistant.today.last-shape'
const JO = signedInAs('staff', ['companies.meetings'])
const SAM: SignIn =
  JO.state === 'signed_in' ? { ...JO, user: { ...JO.user, id: 'sam', name: 'Sam' } } : JO
const JO_ID = visitorOf(JO) ?? ''

/** What a visit left: a day with no meetings, for Jo, on a laptop. */
const KEPT = {
  who: JO_ID,
  phone: false,
  day: 'line',
  wide: false,
  tiles: { 'my-week': 47, 'next-up': 436, 'your-day': 62, tasks: 387.5, waiting: 256, worth: 352 },
  since: { width: 566, height: 40 },
  sync: true,
}

function keep(change: Record<string, unknown> = {}): void {
  window.localStorage.setItem(KEY, JSON.stringify({ ...KEPT, ...change }))
}

/** Every box of the page is drawn, `height` tall and 300px wide. */
function drawn(height: number): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 300, height),
  )
}

function openToday(answer: Today | null, signIn: SignIn = JO) {
  if (answer) mockApi({ [TODAY]: answer })
  else {
    // A server that never answers.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    )
  }
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  return renderWithProviders(<TodayPage />, { queryClient, route: '/assistant' })
}

/** The loading shape on screen: each tile's name and height, in order. */
function shapes(): [string | undefined, string][] {
  return [...document.querySelectorAll<HTMLElement>('[data-slot="today-pending"]')].map((one) => [
    one.dataset.tile,
    one.style.height,
  ])
}

beforeEach(() => {
  window.localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  window.localStorage.clear()
})

describe('what the browser kept, checked', () => {
  it('reads a visit as it was', () => {
    expect(parseShape(JSON.stringify(KEPT), JO_ID, false)).toEqual({
      phone: false,
      day: 'line',
      wide: false,
      tiles: KEPT.tiles,
      since: KEPT.since,
      sync: true,
    })
  })

  it.each<[string, string | null]>([
    ['nothing kept', null],
    ['an empty text', ''],
    ['cut short', '{"who":'],
    ['a list', '[]'],
    ['a number', '7'],
    ['null', 'null'],
    ["another person's", JSON.stringify({ ...KEPT, who: 'sam' })],
    ["a phone's", JSON.stringify({ ...KEPT, phone: true })],
    ['a layout there is no more', JSON.stringify({ ...KEPT, day: 'grid' })],
    ['no tiles', JSON.stringify({ ...KEPT, tiles: {} })],
    ['heights that are no heights', JSON.stringify({ ...KEPT, tiles: { tasks: 'tall' } })],
  ])('gives the usual shape for %s', (_name, raw) => {
    expect(parseShape(raw, JO_ID, false)).toBeNull()
  })

  it('leaves out a tile it doesn’t know, and a height no tile could have', () => {
    const tiles = { tasks: 300, 'old-tile': 200, waiting: 99_999, 'next-up': -4, worth: null }
    const shape = parseShape(JSON.stringify({ ...KEPT, tiles, since: { width: 9 } }), JO_ID, false)
    expect(shape?.tiles).toEqual({ tasks: 300 })
    expect(shape?.since).toBeNull()
  })

  it('knows whose visit it is: the account’s, everyone’s with sign-in off, or no one’s', () => {
    expect(visitorOf(JO)).toBe(JO_ID)
    expect(visitorOf({ state: 'off' })).toBe('everyone')
    expect(visitorOf({ state: 'signed_out' } as SignIn)).toBeNull()
    expect(visitorOf(undefined)).toBeNull()
    keep()
    expect(lastShapeOf(null, false)).toBeNull()
  })

  it('a browser that blocks storage gives the usual shape', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(lastShapeOf(JO_ID, false)).toBeNull()
  })
})

describe('a visit keeps its layout', () => {
  it('the tiles and their heights, the room of Since yesterday, and nothing else', async () => {
    asLaptop()
    drawn(120)
    openToday(bentoDay())
    await screen.findByRole('region', { name: 'Next up' })
    await waitFor(() => {
      expect(window.localStorage.getItem(KEY)).not.toBeNull()
    })
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toEqual({
      who: JO_ID,
      phone: false,
      day: 'medium',
      wide: false,
      sync: true,
      tiles: {
        'my-week': 120,
        'next-up': 120,
        'your-day': 120,
        tasks: 120,
        waiting: 120,
        worth: 120,
      },
      since: { width: 300, height: 120 },
    })
  })

  it('again when a tile changes its height, as when a task is ticked off, until the page is left', async () => {
    asLaptop()
    drawn(120)
    const watchers = new Map<() => void, Set<Element>>()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        seen = new Set<Element>()
        constructor(changed: () => void) {
          watchers.set(changed, this.seen)
        }
        observe(box: Element) {
          this.seen.add(box)
        }
        unobserve(box: Element) {
          this.seen.delete(box)
        }
        disconnect() {
          this.seen.clear()
        }
      },
    )
    const view = openToday(bentoDay())
    const tasks = await screen.findByRole('region', { name: 'Tasks' })
    const watching = () => [...watchers].filter(([, seen]) => seen.has(tasks))
    await waitFor(() => {
      expect(watching()).toHaveLength(1)
    })
    drawn(55)
    for (const [changed] of watching()) changed()
    expect(lastShapeOf(JO_ID, false)?.tiles.tasks).toBe(55)
    view.unmount()
    expect(watching()).toEqual([])
  })

  it('not while tomorrow’s meetings are unfolded: the next visit opens with them shut', async () => {
    asLaptop()
    drawn(120)
    const { user } = openToday(today({ meetings: today().meetings.slice(1) }))
    const day = within(await screen.findByRole('region', { name: 'Your day' }))
    await waitFor(() => {
      expect(window.localStorage.getItem(KEY)).not.toBeNull()
    })
    drawn(480)
    await user.click(day.getByRole('button', { name: 'Tomorrow: 1 meeting' }))
    expect(lastShapeOf(JO_ID, false)?.tiles['your-day']).toBe(120)
  })

  it('not from a page that isn’t drawn', async () => {
    asLaptop()
    keep()
    openToday(bentoDay())
    await screen.findByRole('region', { name: 'Next up' })
    expect(lastShapeOf(JO_ID, false)?.day).toBe('line')
  })

  it('a browser that blocks storage changes nothing on the page', async () => {
    asLaptop()
    drawn(120)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    openToday(bentoDay())
    expect(await screen.findByRole('region', { name: 'Worth a call this month' })).toBeVisible()
  })
})

describe('the next visit, while Today loads', () => {
  it('has the same tiles, each at its height, the room of Since yesterday, and Sync in its place', () => {
    asLaptop()
    keep()
    openToday(null)
    expect(shapes()).toEqual([
      ['my-week', '47px'],
      ['next-up', '436px'],
      ['your-day', '62px'],
      ['tasks', '387.5px'],
      ['waiting', '256px'],
      ['worth', '352px'],
    ])
    expect(document.querySelector('[data-slot="since-room"]')).toHaveStyle({
      width: '566px',
      height: '40px',
    })
    expect(screen.getByRole('button', { name: /^Sync/ })).toBeDisabled()
  })

  it('on a phone: that order, with the room of the buttons and Sync under Next up', () => {
    asPhone()
    keep({ phone: true, day: 'medium', tiles: { 'next-up': 482, tasks: 188, 'your-day': 453 } })
    openToday(null)
    expect(shapes()).toEqual([
      ['next-up', '482px'],
      ['tools', ''],
      ['tasks', '188px'],
      ['your-day', '453px'],
    ])
    // One small tile takes both columns, as on the page.
    expect(document.querySelector('[data-tile="tasks"]')).toHaveClass('col-span-2')
  })

  it('on a phone: the two small tiles side by side, or each the whole width as they were', () => {
    asPhone()
    const tiles = { 'next-up': 482, tasks: 120, waiting: 410 }
    for (const wide of [false, true]) {
      keep({ phone: true, day: 'line', wide, tiles })
      const { unmount } = openToday(null)
      for (const name of ['tasks', 'waiting']) {
        const tile = document.querySelector(`[data-tile="${name}"]`)
        expect(tile?.classList.contains('col-span-2'), `${name}, wide: ${String(wide)}`).toBe(wide)
      }
      unmount()
    }
  })

  it('on a phone, a visit with another project’s item waiting is kept as wide', async () => {
    asPhone()
    drawn(120)
    openToday(today({ items: [waitingItem()] }))
    await screen.findByRole('region', { name: 'Waiting on you' })
    await waitFor(() => {
      expect(lastShapeOf(JO_ID, true)?.wide).toBe(true)
    })
  })

  it.each<[string, () => void]>([
    ['another person on the same computer', () => keep({ who: 'sam' })],
    ['the same person on another kind of screen', () => keep({ phone: true })],
    ['a first visit', () => undefined],
  ])('is the usual shape for %s', (_name, before) => {
    asLaptop()
    before()
    openToday(null)
    expect(shapes().map(([name]) => name)).toEqual([
      'my-week',
      'next-up',
      'your-day',
      'tasks',
      'waiting',
    ])
    expect(document.querySelector('[data-slot="since-room"]')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Sync/ })).toBeNull()
  })

  it('a shared computer: the next person’s visit takes the place of the last one’s', async () => {
    asLaptop()
    keep()
    drawn(90)
    openToday(today({ meetings: [meeting()] }), SAM)
    await screen.findByRole('region', { name: 'Your day' })
    await waitFor(() => {
      expect(lastShapeOf('sam', false)?.day).toBe('short')
    })
    // One person's only: nothing of Jo's visit is left here.
    expect(lastShapeOf(JO_ID, false)).toBeNull()
  })

  it('a first visit’s shape is the same kind of thing, so one path draws both', () => {
    for (const phone of [false, true]) {
      const shape = usualShape(phone)
      const raw = JSON.stringify({ ...shape, who: JO_ID })
      expect(parseShape(raw, JO_ID, phone)).toEqual(shape)
    }
  })
})
