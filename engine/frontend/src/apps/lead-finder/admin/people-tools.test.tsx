/**
 * Admin, People without a scroll to the side (20 Dec 2026, Al-khair's ask): a row's buttons are
 * icons with their names in tooltips, in the same place on every row; Access is a short count with
 * "View access", a pop-up of the ticks whose "Change access" opens Edit; and a phone's row is one
 * cell. Against a fake server, at a laptop's width (1440 px) and a phone's (390 px). Made-up names
 * only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { Person } from '@/api/hooks'
import { ALL_FEATURES, DEFAULT_FEATURES_BY_ROLE } from '@/auth/can'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminPeopleTab from './people'
import { accessLine, accessShort } from './people-rules'

const TOTAL = String(ALL_FEATURES.length)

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
    last_signed_in_at: '2026-12-18T01:00:00Z',
    hubspot_owner: null,
    hubspot: 'none',
    live_voice: false,
    ...changes,
  }
}

/** You, the Platform admin: no Delete on your own row. */
const AL = person({
  id: '11111111-2222-3333-4444-555555555555',
  name: 'Al Sample',
  role: 'platform_admin',
  features: [...ALL_FEATURES],
})
/** Invited, hasn't joined: Copy invite link and Send again. */
const JO = person({
  id: 'aaaaaaaa-2222-3333-4444-555555555555',
  name: 'Jo Sample',
  features: ['companies.call_logs', 'finance.approve', 'finance.card_coding'],
  last_signed_in_at: null,
  invite: {
    sent_at: '2026-12-18T01:00:00Z',
    ends_at: '2026-12-25T01:00:00Z',
    ended: false,
    email_failed: false,
    can_copy: true,
  },
})
/** Switched off: no invite to send. */
const PAT = person({
  id: 'bbbbbbbb-2222-3333-4444-555555555555',
  name: 'Pat Sample',
  role: 'viewer',
  active: false,
  features: [...DEFAULT_FEATURES_BY_ROLE.viewer],
})

function serve(people: readonly Person[]): void {
  mockApi({
    '/api/v1/auth/me': { auth_required: true, user: AL, session: null },
    '/api/v1/hubspot/owners': { owners: [] },
    '/api/v1/people': people,
  })
}

function rowOf(table: HTMLElement, name: string): HTMLElement {
  const row = within(table).getByText(name).closest('tr')
  if (!row) throw new Error(`no row for ${name}`)
  return row
}

/** A row's quick actions, in their order: a button's name, or "slot" for an empty place. */
function toolsOf(row: HTMLElement): string[] {
  const tools = row.querySelector('[data-slot="row-tools"]')
  if (!tools) throw new Error('no quick actions')
  return [...tools.children].map((item) =>
    item.getAttribute('data-slot') === 'tool-slot'
      ? 'slot'
      : (item.getAttribute('aria-label') ?? ''),
  )
}

afterEach(() => {
  toast.dismiss()
})

describe('the short Access words', () => {
  it('says Everything, None yet, or how many ticks are on', () => {
    expect(accessShort({ role: 'admin', features: [], apps: [] })).toBe('Everything')
    expect(accessShort({ role: 'staff', features: [...ALL_FEATURES], apps: [] })).toBe('Everything')
    expect(accessShort({ role: 'staff', features: [], apps: [] })).toBe('None yet')
    expect(accessShort({ role: 'viewer', features: ['calendar.book'], apps: [] })).toBe(
      `1 of ${TOTAL} ticks`,
    )
  })

  it("says who decides an Admin's ticks, and how many are on for anyone else", () => {
    expect(accessLine({ role: 'platform_admin', features: [], apps: [] }, true)).toBe(
      'You are the Platform admin, so you have every tick.',
    )
    expect(accessLine({ role: 'platform_admin', features: [], apps: [] }, false)).toBe(
      'The Platform admin has every tick.',
    )
    expect(accessLine({ role: 'admin', features: [], apps: [] }, false)).toBe(
      'An Admin has every tick.',
    )
    expect(accessLine({ role: 'staff', features: [], apps: [] }, false)).toBe(
      'No ticks are on yet.',
    )
    expect(
      accessLine({ role: 'staff', features: ['ops.jobs', 'calendar.book'], apps: [] }, false),
    ).toBe(`2 of ${TOTAL} ticks are on.`)
  })
})

describe('on a laptop (1440 px)', () => {
  it('has the quick actions as icons, each in the same place on every row', async () => {
    asLaptop()
    serve([AL, JO, PAT])
    renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })

    expect(toolsOf(rowOf(table, 'Al Sample'))).toEqual([
      "Al Sample's activity",
      "Show Al Sample's password",
      'slot',
      'Send an invite to Al',
      'Edit Al Sample',
      'slot',
    ])
    expect(toolsOf(rowOf(table, 'Jo Sample'))).toEqual([
      "Jo Sample's activity",
      "Show Jo Sample's password",
      "Copy Jo's invite link",
      'Send again to Jo',
      'Edit Jo Sample',
      'Delete Jo Sample',
    ])
    expect(toolsOf(rowOf(table, 'Pat Sample'))).toEqual([
      "Pat Sample's activity",
      "Show Pat Sample's password",
      'slot',
      'slot',
      'Edit Pat Sample',
      'Delete Pat Sample',
    ])
    // Icons only: no words on the buttons, and each is the 32px icon size (44px on touch).
    const tools = rowOf(table, 'Jo Sample').querySelector('[data-slot="row-tools"]')
    for (const button of within(tools as HTMLElement).getAllByRole('button')) {
      expect(button).toHaveTextContent('')
      expect(button).toHaveClass('size-8', 'touch:size-11')
    }
  })

  it("names each icon in a tooltip, on hover and on the keyboard's focus", async () => {
    asLaptop()
    serve([AL, JO])
    const { user } = renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    const jo = rowOf(table, 'Jo Sample')

    const edit = within(jo).getByRole('button', { name: 'Edit Jo Sample' })
    await user.hover(edit)
    expect(await screen.findByRole('tooltip', { name: 'Edit' })).toBeInTheDocument()
    await user.unhover(edit)

    for (const [name, tip] of [
      ["Jo Sample's activity", 'Activity'],
      ["Show Jo Sample's password", 'Show password'],
      ["Copy Jo's invite link", 'Copy invite link'],
      ['Send again to Jo', 'Send again'],
      ['Delete Jo Sample', 'Delete'],
      ["View Jo Sample's access", 'View access'],
    ] as const) {
      const control =
        within(jo).queryByRole('button', { name }) ?? within(jo).getByRole('link', { name })
      act(() => {
        control.focus()
      })
      expect(await screen.findByRole('tooltip', { name: tip })).toBeInTheDocument()
      act(() => {
        control.blur()
      })
    }
  })

  it('draws no empty place for a button no row has', async () => {
    asLaptop()
    serve([AL, { ...PAT, active: true }])
    renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    // Nobody's invite waits, so there is no Copy place at all.
    expect(toolsOf(rowOf(table, 'Pat Sample'))).toEqual([
      "Pat Sample's activity",
      "Show Pat Sample's password",
      'Send an invite to Pat',
      'Edit Pat Sample',
      'Delete Pat Sample',
    ])
  })

  it('keeps Last signed in and the HubSpot user for a box with room', async () => {
    asLaptop()
    serve([AL, JO])
    renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((head) => head.textContent)
    expect(heads).toEqual(['Name', 'Role and access', 'Last signed in', 'HubSpot user', 'Actions'])
    expect(within(table).getByRole('columnheader', { name: 'Last signed in' })).toHaveClass(
      'hidden',
      'people-seen:table-cell',
    )
    // The whole table sits in the box it is measured by.
    expect(table.closest('.\\@container\\/people')).not.toBeNull()
  })

  it('"View access" lists the ticks, and "Change access" opens Edit', async () => {
    asLaptop()
    serve([AL, JO])
    const { user } = renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    const jo = rowOf(table, 'Jo Sample')
    expect(within(jo).getByText(`3 of ${TOTAL} ticks`)).toBeInTheDocument()

    const eye = within(jo).getByRole('button', { name: "View Jo Sample's access" })
    await user.click(eye)
    const view = await screen.findByRole('dialog', { name: "Jo Sample's access" })
    expect(view).toHaveAccessibleDescription(`3 of ${TOTAL} ticks are on.`)
    expect(view.querySelector('[data-group="assistant"]')).toHaveTextContent(
      'AssistantCall logs, onMeetings, off',
    )
    expect(view.querySelector('[data-group="finance"]')).toHaveTextContent(
      'FinanceApprove claims and mark them paid, onCode the card statement, on',
    )
    expect(view.querySelector('[data-group="research"]')).toHaveTextContent('ResearchOff')

    await user.click(within(view).getByRole('button', { name: 'Change access' }))
    const edit = await screen.findByRole('dialog', { name: 'Jo Sample' })
    expect(within(edit).getByRole('group', { name: 'Finance' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: "Jo Sample's access" })).toBeNull()
  })

  it('an Admin\'s "View access" says every tick is on', async () => {
    asLaptop()
    serve([AL, JO])
    const { user } = renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    const al = rowOf(table, 'Al Sample')
    expect(within(al).getByText('Everything')).toBeInTheDocument()
    await user.click(within(al).getByRole('button', { name: "View Al Sample's access" }))
    const view = await screen.findByRole('dialog', { name: "Al Sample's access" })
    expect(view).toHaveAccessibleDescription('You are the Platform admin, so you have every tick.')
    expect(view.querySelectorAll('[data-on="false"]')).toHaveLength(0)
    expect(view.querySelector('[data-group="research"]')).toHaveTextContent('ResearchOn')
    // Esc closes it, and the focus goes back to the eye.
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(within(al).getByRole('button', { name: "View Al Sample's access" })).toHaveFocus()
    })
  })
})

describe('on a phone (390 px)', () => {
  it('has one cell a row: who they are, the role and access, then the quick actions', async () => {
    asPhone()
    serve([AL, JO, PAT])
    renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual(['Name'])
    const jo = rowOf(table, 'Jo Sample')
    expect(within(jo).getAllByRole('cell')).toHaveLength(1)
    expect(within(jo).getByText('Staff')).toBeInTheDocument()
    expect(within(jo).getByText(`3 of ${TOTAL} ticks`)).toBeInTheDocument()
    expect(toolsOf(jo)).toEqual([
      "Jo Sample's activity",
      "Show Jo Sample's password",
      "Copy Jo's invite link",
      'Send again to Jo',
      'Edit Jo Sample',
      'Delete Jo Sample',
    ])
    // The invite's status is under the email, as the "Last signed in" column isn't there.
    expect(within(jo).getByText(/^Invited .* · hasn't joined yet$/)).toBeInTheDocument()
  })

  it('"View access" comes up from the bottom, and "Change access" opens Edit', async () => {
    asPhone()
    serve([AL, JO])
    const { user } = renderWithProviders(<AdminPeopleTab />)
    const table = await screen.findByRole('table', { name: 'People' })
    await user.click(
      within(rowOf(table, 'Jo Sample')).getByRole('button', { name: "View Jo Sample's access" }),
    )
    const view = await screen.findByRole('dialog', { name: "Jo Sample's access" })
    expect(view).toHaveAttribute('data-slot', 'bottom-sheet')
    await user.click(within(view).getByRole('button', { name: 'Change access' }))
    expect(await screen.findByRole('dialog', { name: 'Jo Sample' })).toBeInTheDocument()
  })
})
