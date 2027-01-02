/**
 * Your day, as tall as what it holds (PLAN-V41 T1-4, choice 8), against a fake server: a day with
 * no meetings as one line across the page (a short tile on a phone), with the next client meeting,
 * "Book a meeting" for whoever may book one, and tomorrow's one click away; and a short day, with
 * tomorrow's meetings under today's. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { Today } from '@/api/types'
import { signedInAs } from '@/apps/research/test-reports'
import type { Feature } from '@/auth/can'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { closeCard } from '../card/store'
import { showOnScreen } from '../voice/on-screen'
import { closeVoiceBar } from '../voice/store'
import { bentoDay, meeting, nextMeeting, NORTHWIND, SAMPLE, TEST_NOW, today } from './fixtures'
import TodayPage from './index'

const TODAY = '/api/v1/companies/assistant/today'
const TICKS: Feature[] = ['companies.companies', 'companies.call_logs', 'companies.meetings']
const BOOKS: Feature[] = [...TICKS, 'calendar.book']

interface Who {
  features?: Feature[]
  role?: 'staff' | 'viewer'
}

function openToday(day: Today, { features = TICKS, role = 'staff' }: Who = {}) {
  mockApi({ [TODAY]: day })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signedInAs(role, features))
  return renderWithProviders(<TodayPage />, { queryClient, route: '/assistant' })
}

/** A busy day with no meeting today. `change`: what else it has. */
function quietDay(change: Partial<Today> = {}): Today {
  return bentoDay({ meetings: [], next_meeting: nextMeeting(), ...change })
}

const TOMORROW = [
  meeting({
    id: 'm2',
    day: 'tomorrow',
    title: 'Design review',
    starts_at: '2026-11-20T14:00:00+11:00',
    company: SAMPLE,
  }),
  meeting({
    id: 'm3',
    day: 'tomorrow',
    title: 'Site walk',
    starts_at: '2026-11-20T16:00:00+11:00',
    company: NORTHWIND,
  }),
]

async function yourDay(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Your day' })
}

function active(): string | null {
  return document.activeElement?.getAttribute('data-row') ?? null
}

/** The rows J goes through, until it stops moving. */
async function walk(press: () => Promise<void>): Promise<string[]> {
  const seen: string[] = []
  for (let step = 0; step < 20; step += 1) {
    await press()
    const row = active()
    if (row === null || row === seen.at(-1)) break
    seen.push(row)
  }
  return seen
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  showOnScreen(null)
  act(() => {
    closeVoiceBar()
    closeCard()
  })
})

describe('a day with no meetings', () => {
  it('on a laptop: one line across the page, its title beside its words, and Next up as wide', async () => {
    asLaptop()
    openToday(quietDay())
    const day = await yourDay()
    expect(day).toHaveTextContent(
      'No meetings today. Next: Tue 1 Dec, 10:00 am, Northwind Pty Ltd.',
    )
    expect(within(day).getByText(/^No meetings today/)).toHaveClass('font-serif')
    // The strip My week has: the title is small, on the line.
    expect(within(day).getByRole('heading', { name: 'Your day' })).toHaveClass('text-ui')
    // Neither is in a column of its own, so both are the whole width.
    const next = screen.getByRole('region', { name: 'Next up' })
    for (const box of [next.parentElement, day, day.parentElement]) {
      expect(box?.className).not.toMatch(/float-/)
    }
    expect(within(day).queryByRole('button')).toBeNull()
  })

  it.each<[string, Partial<Today>, string]>([
    [
      'tomorrow',
      { next_meeting: nextMeeting({ starts_at: '2026-11-20T14:00:00+11:00', company: SAMPLE }) },
      'No meetings today. Next: tomorrow, 2:00 pm, Sample Logistics Pty Ltd.',
    ],
    [
      'none ahead',
      { next_meeting: { state: 'none', meeting: null } },
      'No meetings today, and none in the next 2 weeks.',
    ],
    [
      'an account not linked to HubSpot yet',
      { next_meeting: { state: 'not_known', meeting: null } },
      'No meetings today.',
    ],
    ['a server that doesn’t say', { next_meeting: undefined }, 'No meetings today.'],
  ])('says it in one line: %s', async (_name, change, words) => {
    asLaptop()
    openToday(quietDay(change))
    const day = within(await yourDay())
    expect(day.getByText(/^No meetings today/).textContent).toBe(words)
  })

  it.each<[string, () => void]>([
    ['a laptop', asLaptop],
    ['a phone', asPhone],
  ])('has "Book a meeting" for whoever may book one, on %s', async (_name, size) => {
    size()
    const books = openToday(quietDay(), { features: BOOKS })
    const link = within(await yourDay()).getByRole('link', { name: 'Book a meeting' })
    expect(link).toHaveAttribute('href', '/calendar?book=1')
    // Quiet: Next up's is the page's one Navy button. A fingertip's size on a touch screen.
    expect(link).toHaveAttribute('data-variant', 'outline')
    expect(link).toHaveClass('touch:h-11')
    books.unmount()

    const noTick = openToday(quietDay())
    expect(within(await yourDay()).queryByRole('link')).toBeNull()
    noTick.unmount()

    openToday(quietDay(), { features: BOOKS, role: 'viewer' })
    expect(within(await yourDay()).queryByRole('link')).toBeNull()
  })

  it.each<[string, () => void]>([
    ['a laptop', asLaptop],
    ['a phone', asPhone],
  ])('keeps tomorrow’s meetings one click away, on %s', async (_name, size) => {
    size()
    const { user } = openToday(quietDay({ meetings: TOMORROW }))
    const day = within(await yourDay())
    const fold = day.getByRole('button', { name: 'Tomorrow: 2 meetings' })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(day.queryByRole('article')).toBeNull()
    await user.click(fold)
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    expect(day.getAllByRole('article').map((one) => one.getAttribute('data-row'))).toEqual([
      'meeting:m2',
      'meeting:m3',
    ])
    expect(
      day.getByRole('button', { name: /^Draft the pre-read: Sample Logistics/ }),
    ).toBeInTheDocument()
  })

  it('tomorrow’s are rows for J and K only while they show', async () => {
    asLaptop()
    const { user } = openToday(quietDay({ meetings: TOMORROW }))
    const day = within(await yourDay())
    const shut = await walk(() => user.keyboard('j'))
    expect(shut).not.toContain('meeting:m2')
    await user.click(day.getByRole('button', { name: 'Tomorrow: 2 meetings' }))
    await user.keyboard('k'.repeat(shut.length + 2))
    const open = await walk(() => user.keyboard('j'))
    expect(open.filter((row) => row.startsWith('meeting:'))).toEqual(['meeting:m2', 'meeting:m3'])
  })

  it('on a phone: a short tile in its usual place, its title on top', async () => {
    asPhone()
    openToday(quietDay(), { features: BOOKS })
    const day = await yourDay()
    expect(within(day).getByRole('heading', { name: 'Your day' })).toHaveClass('text-section')
    expect(
      [...document.querySelectorAll('[data-slot="today-tile"]')].map((one) =>
        one.getAttribute('data-tile'),
      ),
    ).toEqual(['next-up', 'my-week', 'tasks', 'waiting', 'your-day', 'worth'])
  })
})

describe('a short day', () => {
  it.each<[string, () => void]>([
    ['a laptop', asLaptop],
    ['a phone', asPhone],
  ])(
    'one or two meetings: tomorrow’s show under them with no click, on %s',
    async (_name, size) => {
      size()
      const two = [
        meeting({ id: 'm1' }),
        meeting({ id: 'm9', starts_at: '2026-11-19T15:00:00+11:00' }),
      ]
      for (const now of [two.slice(0, 1), two]) {
        const view = openToday(bentoDay({ meetings: [...now, ...TOMORROW] }))
        const day = within(await yourDay())
        expect(day.queryByRole('button', { name: /^Tomorrow/ })).toBeNull()
        const list = day.getByRole('list', { name: 'Tomorrow' })
        expect(day.getByRole('heading', { name: 'Tomorrow' })).toBeVisible()
        expect(
          within(list)
            .getAllByRole('article')
            .map((one) => one.getAttribute('data-row')),
        ).toEqual(['meeting:m2', 'meeting:m3'])
        view.unmount()
      }
    },
  )

  it('with none tomorrow, it says nothing of tomorrow', async () => {
    asLaptop()
    openToday(bentoDay({ meetings: [meeting()] }))
    const day = within(await yourDay())
    expect(day.queryByText(/Tomorrow/)).toBeNull()
  })

  it('three or more: tomorrow’s are folded under them, as before', async () => {
    asLaptop()
    const three = ['10', '13', '15'].map((hour) =>
      meeting({ id: `at-${hour}`, starts_at: `2026-11-19T${hour}:00:00+11:00` }),
    )
    const { user } = openToday(bentoDay({ meetings: [...three, ...TOMORROW] }))
    const day = within(await yourDay())
    expect(day.getAllByRole('article')).toHaveLength(3)
    const fold = day.getByRole('button', { name: 'Tomorrow: 2 more' })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    await user.click(fold)
    await waitFor(() => {
      expect(day.getAllByRole('article')).toHaveLength(5)
    })
  })

  it('the tiles keep their places while tomorrow’s are unfolded', async () => {
    asLaptop()
    const three = ['10', '13', '15'].map((hour) =>
      meeting({ id: `at-${hour}`, starts_at: `2026-11-19T${hour}:00:00+11:00` }),
    )
    const { user } = openToday(today({ meetings: [...three, ...TOMORROW] }))
    const day = within(await yourDay())
    const places = () =>
      ['Tasks', 'Waiting on you'].map((name) => screen.getByRole('region', { name }).className)
    const before = places()
    await user.click(day.getByRole('button', { name: 'Tomorrow: 2 more' }))
    expect(places()).toEqual(before)
  })
})
