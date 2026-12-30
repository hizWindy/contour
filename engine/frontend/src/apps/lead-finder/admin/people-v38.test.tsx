/**
 * Admin, People with PLAN-V38's three ticks (T1-1, choice 2), against the generated contract and a
 * fake server, at a laptop's width (1440 px) and a phone's (390 px): the Strategy meeting's group
 * right after the Assistant's, with "See key projects and update your own" and "Run the meeting
 * and send the minutes", and Reporting's "Strategy meeting" report (Part 7). Each is off until the
 * Platform admin ticks it, for Staff and a Viewer alike; an Admin has all three. Made-up names
 * only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import { ALL_FEATURES, type Feature } from '@/auth/can'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminPeopleTab from './people'
import { accessOf } from './people-rules'

const JOIN = 'See key projects and update your own'
const RUN = 'Run the meeting and send the minutes'

/** The three ticks, as the sheet shows them: [group, tick, key]. */
const TICKS: readonly [group: string, tick: string, key: Feature][] = [
  ['Reporting', 'Strategy meeting', 'dashboards.strategy'],
  ['Strategy meeting', JOIN, 'strategy_meeting.join'],
  ['Strategy meeting', RUN, 'strategy_meeting.run'],
]

function person(changes: Partial<Person> & Pick<Person, 'id' | 'name'>): Person {
  return {
    email: `${changes.name.split(' ')[0]?.toLowerCase() ?? 'person'}@example.test`,
    username: null,
    position: null,
    role: 'staff',
    apps: [],
    features: [],
    active: true,
    created_at: '2026-12-01T00:00:00Z',
    last_signed_in_at: null,
    hubspot_owner: null,
    hubspot: 'none',
    live_voice: false,
    ...changes,
  }
}

const JO = person({
  id: 'aaaaaaaa-2222-3333-4444-555555555555',
  name: 'Jo Sample',
  features: ['companies.call_logs'],
})

/** A fake server that keeps the people and saves a PATCH. */
function servePeople(start: readonly Person[]): Call[] {
  let people = [...start]
  const answers: Record<string, unknown> = {
    '/api/v1/auth/me': { auth_required: false, user: null, session: null },
    '/api/v1/hubspot/owners': { owners: [] },
    '/api/v1/people': (call: Call) => (call.method === 'GET' ? Response.json(people) : undefined),
  }
  for (const each of start) {
    answers[`/api/v1/people/${each.id}`] = (call: Call) => {
      if (call.method !== 'PATCH') return undefined
      const saved = { ...each, ...people.find((item) => item.id === each.id) }
      const next = { ...saved, ...(call.body as Partial<Person>) }
      people = people.map((item) => (item.id === each.id ? next : item))
      return Response.json(next)
    }
  }
  return mockApi(answers)
}

function legendsOf(sheet: HTMLElement): (string | null)[] {
  return [...sheet.querySelectorAll('fieldset > legend')].map((legend) => legend.textContent)
}

function tick(sheet: HTMLElement, group: string, name: string): HTMLElement {
  return within(within(sheet).getByRole('group', { name: group })).getByRole('checkbox', { name })
}

function patches(calls: readonly Call[]): unknown[] {
  return calls.filter((call) => call.method === 'PATCH').map((call) => call.body)
}

/** Picks a role in the sheet, as a person would. */
async function pickRole(sheet: HTMLElement, name: string, user: UserEvent): Promise<void> {
  await user.click(within(sheet).getByRole('combobox', { name: 'Role' }))
  await user.click(await screen.findByRole('option', { name }))
}

afterEach(() => {
  toast.dismiss()
})

describe.each([
  ['1440 px (a laptop)', asLaptop],
  ['390 px (a phone)', asPhone],
])('at %s', (_, width) => {
  it('shows the Strategy meeting right after the Assistant, its ticks off for Staff and a Viewer', async () => {
    width()
    servePeople([JO])
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: 'Add a person' }))
    const sheet = await screen.findByRole('dialog', { name: 'Add a person' })

    const legends = legendsOf(sheet)
    expect(legends.indexOf('Strategy meeting')).toBe(legends.indexOf('Assistant') + 1)
    const group = within(sheet).getByRole('group', { name: 'Strategy meeting' })
    expect(
      within(group)
        .getAllByRole('checkbox')
        .map((box) => box.closest('label')?.textContent),
    ).toEqual([JOIN, RUN])
    for (const role of ['Staff', 'Viewer']) {
      if (role === 'Viewer') await pickRole(sheet, 'Viewer', user)
      for (const [name, label] of TICKS) {
        expect(tick(sheet, name, label), `${role}: ${label}`).not.toBeChecked()
        expect(tick(sheet, name, label), `${role}: ${label}`).toBeEnabled()
      }
    }

    await pickRole(sheet, 'Admin', user)
    for (const [name, label] of TICKS) {
      expect(tick(sheet, name, label), `Admin: ${label}`).toBeChecked()
      expect(tick(sheet, name, label), `Admin: ${label}`).toBeDisabled()
    }
  })

  it('saves each tick under its own key, and one never brings another', async () => {
    width()
    const calls = servePeople([JO])
    const { user } = renderWithProviders(<AdminPeopleTab />)
    await user.click(await screen.findByRole('button', { name: 'Edit Jo Sample' }))
    const sheet = await screen.findByRole('dialog')

    // The Run tick alone: it opens the pages too, so it never needs Join (choice 2).
    await user.click(tick(sheet, 'Strategy meeting', RUN))
    await waitFor(() => {
      expect(patches(calls)).toEqual([
        { features: ['companies.call_logs', 'strategy_meeting.run'] },
      ])
    })
    await waitFor(() => {
      expect(tick(sheet, 'Strategy meeting', RUN)).toBeChecked()
    })
    expect(tick(sheet, 'Strategy meeting', JOIN)).not.toBeChecked()
    expect(tick(sheet, 'Reporting', 'Strategy meeting')).not.toBeChecked()

    const sent: Feature[] = ['companies.call_logs', 'strategy_meeting.run']
    for (const [name, label, key] of TICKS.filter(([, , key]) => key !== 'strategy_meeting.run')) {
      await waitFor(() => {
        expect(tick(sheet, name, label)).toBeEnabled()
      })
      await user.click(tick(sheet, name, label))
      sent.push(key)
      await waitFor(() => {
        expect(patches(calls).at(-1)).toEqual({
          features: ALL_FEATURES.filter((feature) => sent.includes(feature)),
        })
      })
    }
    expect(patches(calls)).toHaveLength(3)
  })
})

describe('the Access column', () => {
  const access = (features: Feature[]): string => accessOf({ role: 'staff', features, apps: [] })

  it('names the project when both its ticks are on, else the tick', () => {
    expect(access(['strategy_meeting.join', 'strategy_meeting.run'])).toBe('Strategy meeting')
    expect(access(['strategy_meeting.join'])).toBe(JOIN)
    expect(access(['strategy_meeting.run'])).toBe(RUN)
  })

  it("never lets Reporting's report read as the project", () => {
    expect(access(['dashboards.strategy'])).toBe('Strategy meeting in Reporting')
    expect(access(['dashboards.strategy', 'strategy_meeting.join', 'strategy_meeting.run'])).toBe(
      'Strategy meeting in Reporting, Strategy meeting',
    )
  })

  it('shows in "View access", in the menu’s order', async () => {
    asLaptop()
    servePeople([
      { ...JO, features: ['strategy_meeting.run', 'companies.call_logs', 'calendar.book'] },
    ])
    const { user } = renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    const row = within(table).getByText('Jo Sample').closest('tr')
    expect(row).not.toBeNull()
    if (!row) return
    expect(within(row).getByText(`3 of ${String(ALL_FEATURES.length)} ticks`)).toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: "View Jo Sample's access" }))
    const view = await screen.findByRole('dialog', { name: "Jo Sample's access" })
    const on = [...view.querySelectorAll('[data-on="true"]')].map((item) =>
      (item.textContent ?? '').replace(/, on$/, ''),
    )
    expect(on).toEqual(['Call logs', RUN, 'Book meetings in Outlook'])
    // The Strategy meeting's other tick shows as off beside it.
    expect(view.querySelector('[data-group="strategy_meeting"]')).toHaveTextContent(
      `Strategy meeting${JOIN}, off${RUN}, on`,
    )
  })
})
