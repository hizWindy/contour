/**
 * What we promised, in the brief before a booked meeting (PLAN-V41 T3-3, choice 35): the real brief
 * (`apps/calendar/booking/brief-panel.tsx`) with its own fake server, and the promises in front of
 * it. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BriefPanel from '@/apps/calendar/booking/brief-panel'
import { bookingServer } from '@/apps/calendar/booking/fake-server'
import { BOOKING_ID, briefOut, NORTHWIND_BOOKING } from '@/apps/calendar/booking/fixtures'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import { promise, promisesServer, threePromises, TASKS_NOT_CHECKED } from './fixtures'

const NORTHWIND = NORTHWIND_BOOKING.company?.id ?? ''
const WITH_MEETINGS = ['calendar.book', 'companies.meetings']

beforeEach(() => {
  asLaptop()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-07T23:15:00Z') })
})

function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-slot="promise"]:not([inert])')]
}

/** The brief of the Northwind meeting, open, with what was promised them. */
async function openBrief(
  changes: Parameters<typeof promisesServer>[0] = {},
  features: string[] = WITH_MEETINGS,
) {
  bookingServer({
    bookings: [NORTHWIND_BOOKING],
    features,
    brief: briefOut({ booking: NORTHWIND_BOOKING }),
  })
  const server = promisesServer({
    behind: true,
    promises: { [NORTHWIND]: threePromises() },
    ...changes,
  })
  const shown = renderWithProviders(<BriefPanel bookingId={BOOKING_ID} onClose={vi.fn()} />)
  const brief = await screen.findByRole('dialog', { name: 'Before the meeting: Northwind' })
  return { ...shown, server, brief: within(brief), box: brief }
}

describe('the brief', () => {
  it('shows 3 at most after the last contact, then how many more', async () => {
    const { brief, server } = await openBrief({
      promises: { [NORTHWIND]: [...threePromises(), promise('p4'), promise('p5')] },
    })
    expect(await brief.findByRole('heading', { level: 3, name: 'What we promised' })).toBeVisible()
    expect(brief.getAllByRole('heading', { level: 3 }).map((one) => one.textContent)).toEqual([
      "Who's coming",
      'Last contact',
      'What we promised',
      'The deal',
      expect.stringMatching(/^News since/),
    ])
    expect(rows()).toHaveLength(3)
    expect(brief.getByText('And 2 more.')).toBeVisible()
    // One question for the two parts of it.
    expect(server.sent('GET').map((call) => call.search.toString())).toEqual([
      `company_key=${NORTHWIND}&limit=3`,
    ])
  })

  it('says that AI wrote only the promises', async () => {
    const { brief } = await openBrief()
    expect(
      await brief.findByText('The rest is built from saved data. No AI wrote it.'),
    ).toBeVisible()
    expect(brief.queryByText('Built from saved data. No AI wrote this.')).toBeNull()
  })

  it('brings the next one up as one leaves', async () => {
    const { brief, user } = await openBrief({
      promises: { [NORTHWIND]: [...threePromises(), promise('p4', { words: 'Send lift times' })] },
    })
    await brief.findByText('And 1 more.')
    await user.click(brief.getByRole('button', { name: /^Done: Bring two options/ }))
    await waitFor(() => {
      expect(rows().map((row) => row.querySelector('p')?.textContent)).toEqual([
        'Send the revised floor plan',
        'Ask our builder about the power',
        'Send lift times',
      ])
    })
    expect(brief.queryByText(/^And \d+ more\.$/)).toBeNull()
  })

  it('keeps the focus in the panel as the last one leaves', async () => {
    const { box, user, brief } = await openBrief({ promises: { [NORTHWIND]: [promise('p1')] } })
    const done = await brief.findByRole('button', { name: /^Done/ })
    done.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(brief.queryByRole('heading', { name: 'What we promised' })).toBeNull()
    })
    expect(box).toContainElement(document.activeElement as HTMLElement)
  })

  it('says it when HubSpot is too slow for the tasks', async () => {
    const { brief } = await openBrief({ sentence: TASKS_NOT_CHECKED })
    expect(await brief.findByText(TASKS_NOT_CHECKED)).toBeVisible()
  })

  it.each([
    ['with nothing promised', { promises: {} }, WITH_MEETINGS, 1],
    ['with the helper off', { on: false }, WITH_MEETINGS, 1],
    ['for somebody without the Meetings tick, and asks nothing', {}, ['calendar.book'], 0],
  ])('is as it was %s', async (_, changes, features, asked) => {
    const { brief, server } = await openBrief(changes, features)
    expect(await brief.findByText('Built from saved data. No AI wrote this.')).toBeVisible()
    await waitFor(() => {
      expect(server.sent('GET')).toHaveLength(asked)
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(brief.queryByRole('heading', { name: 'What we promised' })).toBeNull()
    expect(brief.getByText('Built from saved data. No AI wrote this.')).toBeVisible()
  })
})
