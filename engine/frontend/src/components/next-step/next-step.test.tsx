/**
 * The shared next step (PLAN-V31 choice 35, T4-2): each of the Deals list's steps has its words and
 * its flow, a step this person can't take opens the deal instead, what a person may open comes
 * from who is signed in, and the button is a link that says its row. Reporting's own buttons go
 * through the same `placeOf` (`apps/dashboards/actions.test.ts`). Made-up names only.
 */
import { renderHook, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type { DealRow } from '@/api/types'
import type { Feature } from '@/auth/can'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  dealNextStep,
  NEXT_STEP_LABELS,
  NextStepButton,
  placeOf,
  useNextStepAccess,
  type NextStepAccess,
} from '.'

const ALL: NextStepAccess = { companies: true, callPrep: true, deals: true, hubspot: true }

const IN_HUBSPOT = 'https://app.hubspot.com/contacts/12345/deal/901'

/** A deal on the Deals list, with the fields a next step reads. */
function deal(next: DealRow['next_step'], more: Partial<DealRow> = {}) {
  return {
    deal_id: '901',
    company_key: '301',
    hubspot_url: IN_HUBSPOT,
    next_step: next,
    ...more,
  }
}

/** The deal's page as the Deals list builds it: with the list it was opened from. */
const FROM_LIST = '/deals/901?owner=everyone&rating=red'

describe('a Deals list row’s next step', () => {
  it('has each step’s words and flow', () => {
    expect(dealNextStep(deal('call_now'), ALL, FROM_LIST)).toEqual({
      key: 'call_now',
      label: 'Call now',
      kind: 'call',
      href: '/companies/301?prep=1',
      external: false,
    })
    // The fills on the deal's page set an empty next step.
    expect(dealNextStep(deal('set_next_step'), ALL, FROM_LIST)).toMatchObject({
      label: 'Set a next step',
      href: FROM_LIST,
      external: false,
    })
    // Until A7, the deal opens.
    expect(dealNextStep(deal('fix_close_date'), ALL, FROM_LIST)).toMatchObject({
      label: 'Fix the close date',
      href: FROM_LIST,
      external: false,
    })
    // No flow here yet (A8): the deal in HubSpot, in a new tab.
    expect(dealNextStep(deal('add_contact'), ALL, FROM_LIST)).toMatchObject({
      label: 'Add a contact',
      kind: null,
      href: IN_HUBSPOT,
      external: true,
    })
    expect(dealNextStep(deal('open'), ALL, FROM_LIST)).toMatchObject({
      label: 'Open',
      kind: 'open',
      href: FROM_LIST,
    })
  })

  it('opens the deal when the row has no step, and at its own address by default', () => {
    expect(dealNextStep(deal(undefined), ALL)).toMatchObject({
      key: 'open',
      href: '/deals/901',
    })
    expect(dealNextStep(deal('open', { deal_id: 'd/1 2' }), ALL)?.href).toBe('/deals/d%2F1%202')
  })

  it('opens the deal instead of a step this person can’t take', () => {
    const viewer = { ...ALL, callPrep: false }
    expect(dealNextStep(deal('call_now'), viewer, FROM_LIST)).toMatchObject({
      key: 'open',
      label: 'Open',
      href: FROM_LIST,
    })
    expect(dealNextStep(deal('call_now'), { ...ALL, companies: false })?.key).toBe('open')
    // Call prep is a HubSpot company's.
    expect(dealNextStep(deal('call_now', { company_key: '' }), ALL)?.key).toBe('open')
    // No HubSpot user, or an address that isn't a web address: no HubSpot link.
    expect(dealNextStep(deal('add_contact'), { ...ALL, hubspot: false })?.key).toBe('open')
    expect(
      dealNextStep(deal('add_contact', { hubspot_url: 'javascript:alert(1)' }), ALL)?.key,
    ).toBe('open')
  })

  it('has no button when this person may open none of it', () => {
    const none = { companies: false, callPrep: false, deals: false, hubspot: false }
    for (const step of Object.keys(NEXT_STEP_LABELS) as DealRow['next_step'][]) {
      expect(dealNextStep(deal(step), none), step).toBeNull()
    }
    // Without the Deals tick, Open still opens the deal in HubSpot.
    expect(dealNextStep(deal('fix_close_date'), { ...none, hubspot: true })).toMatchObject({
      key: 'open',
      href: IN_HUBSPOT,
      external: true,
    })
  })
})

describe('placeOf, for Reporting and Deals alike', () => {
  const target = { companyKey: '303', dealPage: null, hubspotUrl: IN_HUBSPOT }

  it('opens a company with no deal in HubSpot, and leaves out what can’t be opened', () => {
    expect(placeOf('open', target, ALL)).toEqual({ href: IN_HUBSPOT, external: true })
    expect(placeOf('fix_close_date', target, ALL)).toBeNull()
    expect(placeOf('open', target, { ...ALL, hubspot: false })).toBeNull()
    expect(placeOf('call_now', { ...target, companyKey: null }, ALL)).toBeNull()
  })
})

function signedIn(role: 'admin' | 'staff' | 'viewer', features: Feature[], hubspot = 'linked') {
  return {
    state: 'signed_in',
    user: {
      id: '22222222-3333-4444-5555-666666666666',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role,
      apps: ['companies'],
      features,
      hubspot,
    },
  } as SignIn
}

function accessAs(signIn: SignIn): NextStepAccess {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  // Nothing is asked of the server: the person is in the cache.
  vi.stubGlobal('fetch', vi.fn())
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return renderHook(() => useNextStepAccess(), { wrapper }).result.current
}

describe('what a person may open', () => {
  it('reads the ticks, and a Viewer has no call prep', () => {
    const ticks: Feature[] = ['companies.companies', 'companies.call_prep', 'companies.deals']
    expect(accessAs(signedIn('staff', ticks))).toEqual(ALL)
    expect(accessAs(signedIn('viewer', ticks)).callPrep).toBe(false)
    expect(accessAs(signedIn('staff', ['companies.deals'], 'none'))).toEqual({
      companies: false,
      callPrep: false,
      deals: true,
      hubspot: false,
    })
  })
})

describe('the button', () => {
  it('is a link that says its row, and says a HubSpot link opens a new tab', () => {
    const call = dealNextStep(deal('call_now'), ALL)
    const contact = dealNextStep(deal('add_contact'), ALL)
    if (!call || !contact) throw new Error('no step')
    renderWithProviders(
      <>
        <NextStepButton action={call} context="Northwind - Fitout" />
        <NextStepButton action={contact} context="Sample Logistics Pty Ltd - Refit" main />
      </>,
    )
    expect(screen.getByRole('link', { name: 'Call now, Northwind - Fitout' })).toHaveAttribute(
      'href',
      '/companies/301?prep=1',
    )
    const there = screen.getByRole('link', {
      name: 'Add a contact, Sample Logistics Pty Ltd - Refit, opens in a new tab',
    })
    expect(there).toHaveAttribute('target', '_blank')
    expect(there).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    // The page's one main button is Navy; the others are quiet.
    expect(there).toHaveClass('bg-primary')
    expect(screen.getByRole('link', { name: /^Call now/ })).not.toHaveClass('bg-primary')
  })

  it('is a button with its note when it doesn’t only open a page', async () => {
    const onClick = vi.fn()
    const { user } = renderWithProviders(
      <TooltipProvider>
        <NextStepButton
          action={{
            key: 'draft',
            label: 'Draft all follow-ups',
            kind: 'draft',
            note: 'One card at a time.',
          }}
          size="default"
          onClick={onClick}
        />
      </TooltipProvider>,
    )
    const button = screen.getByRole('button', { name: 'Draft all follow-ups' })
    expect(button).toHaveAccessibleDescription('One card at a time.')
    await user.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
