/**
 * An admin's Results link with Show deleted on, opened by someone else (the PLAN-V34 T1-6 check: a
 * Staff user read "Admins only. The leads couldn't be loaded."). Show deleted is an admin's alone,
 * so the page opens as if it weren't in the link, and never asks for the deleted leads.
 */
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi, type Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asLaptop } from '@/test/screen'
import ResultsPage from '../results'
import { ADMIN, DELETED_AT, lead, STAFF } from './fixtures'

const NORTHWIND = lead('10000000-0000-4000-8000-000000000001')
const GONE = lead('10000000-0000-4000-8000-000000000005', {
  company: 'Sample Duplicate',
  deleted_at: DELETED_AT,
})

/** The leads, and a 403 for anyone but an admin who asks for the deleted ones, as the server does. */
function serve(me: typeof STAFF | typeof ADMIN): Call[] {
  const admin = me.user.role === 'admin'
  const listed = (call: Call) => {
    if (call.search.includes('include_deleted=true')) {
      if (!admin) {
        return Response.json(
          { title: 'Admins only', status: 403, detail: null, code: 'admin_only' },
          { status: 403 },
        )
      }
      return Response.json({ total: 2, items: [NORTHWIND, GONE] })
    }
    return undefined
  }
  return mockApi({
    '/api/v1/auth/me': me,
    '/api/v1/lead-finder/leads': (call: Call) =>
      listed(call) ?? Response.json({ total: 1, items: [NORTHWIND] }),
  })
}

function deletedAsked(calls: Call[]): boolean {
  return calls.some(
    (call) => call.path.startsWith('/api/v1/lead-finder/leads') && call.search.includes('deleted'),
  )
}

describe('a Results link with Show deleted', () => {
  it('opens for Staff without it: the leads, and no "Admins only"', async () => {
    const calls = serve(STAFF)
    asLaptop()
    renderWithProviders(<ResultsPage />, { route: '/results?include_deleted=true' })
    expect(await screen.findByText('Northwind Advisory')).toBeInTheDocument()
    expect(screen.queryByText('Admins only')).toBeNull()
    expect(screen.queryByText('Deleted leads shown')).toBeNull()
    expect(deletedAsked(calls)).toBe(false)
  })

  it('opens for an admin with it', async () => {
    serve(ADMIN)
    asLaptop()
    renderWithProviders(<ResultsPage />, { route: '/results?include_deleted=true' })
    expect(await screen.findByText('Sample Duplicate')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Filters in use' })).toHaveTextContent(
      'Deleted leads shown',
    )
  })
})
