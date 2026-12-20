/**
 * A company's record with the work first (PLAN-V40 Part 4): two columns by the view's own box
 * (T4-1). jsdom draws nothing, so these check the order and the classes; `scripts/company-page.js`
 * checks the real columns in Chromium at every size, and the dialog at 768px. Made-up names only.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CompanyDetail } from '@/api/types'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { CallNote, CompanyView, CompanyViewPending } from './company-view'

const TODAY = '2026-12-21'

/** Northwind: 3 people, 2 meetings and 1 call, like the company the plan describes. */
function company(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    key: '101',
    source: 'hubspot',
    name: 'Northwind Pty Ltd',
    domain: 'northwind.example.com',
    website: null,
    city: 'Melbourne',
    state: 'VIC',
    industry: 'Financial Services',
    staff: 50,
    linkedin_staff: 50,
    description: 'A made-up financial services firm with one office in Melbourne.',
    owner: 'Jo Sample',
    lifecycle_stage: 'Lead',
    last_talk: '2026-12-18',
    last_talk_note: 'Rang the switchboard. Left a message with reception.',
    next_lease_end: null,
    deal: 'none',
    hubspot_url: null,
    offices: [
      {
        label: 'Melbourne',
        city: 'Melbourne',
        street: '1 Sample Street',
        level: 'Level 5',
        lease_end: null,
        moved_in: null,
        office_m2: null,
        linkedin_staff: 50,
        quality: null,
      },
    ],
    deals: [
      {
        name: 'Melbourne fit-out',
        stage: 'Qualified Deal',
        state: 'open',
        pipeline: 'Sales Pipeline',
        amount_aud: '1500000',
        close_date: '2027-03-01',
        owner: 'Jo Sample',
        next_step: 'Site visit',
        hubspot_url: null,
      },
    ],
    notes: [],
    people: [
      { id: '201', name: 'Dana Sample', title: 'COO', phone: null, last_activity: null },
      { id: '202', name: 'Ravi Sample', title: 'CEO', phone: null, last_activity: null },
      { id: '203', name: 'Mia Sample', title: null, phone: null, last_activity: null },
    ],
    calls: [
      {
        id: '301',
        called_at: '2026-11-27T01:00:00Z',
        person: 'Dana Sample',
        owner: 'Jo Sample',
        minutes: null,
        outcome: 'No answer',
        note: 'Rang the switchboard. Left a message with reception.',
        hubspot_url: null,
      },
    ],
    people_status: 'ready',
    lead: null,
    ...changes,
  }
}

function view(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-slot=company-view]')
  if (!found) throw new Error('No company view on screen.')
  return found
}

function column(name: 'work' | 'facts'): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-slot=company-${name}]`)
  if (!found) throw new Error(`No ${name} column on screen.`)
  return found
}

function titles(inside: HTMLElement): (string | null)[] {
  return [...inside.querySelectorAll('h3')].map((title) => title.textContent)
}

describe("a company's record in two columns (PLAN-V40 T4-1)", () => {
  it('lays itself out by its own box: one column, and two from 56rem of box', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company()} today={TODAY} />)
    // The box the columns measure (`company-wide` in styles/index.css), not the screen.
    expect(view()).toHaveClass('@container/company')
    const columns = column('work').parentElement
    expect(columns).toHaveClass(
      'grid',
      'grid-cols-1',
      'company-wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
    )
    expect(columns).toContainElement(column('facts'))
    // Neither column can be pushed wider than its share by a long word.
    expect(column('work')).toHaveClass('min-w-0')
    expect(column('facts')).toHaveClass('min-w-0')
    const css = readFileSync(join(import.meta.dirname, '../../styles/index.css'), 'utf8')
    expect(css).toMatch(
      /@custom-variant company-wide \{\s*@container company \(min-width: 56rem\) \{\s*@slot;/,
    )
  })

  it('puts the work first, then the facts: one column reads in that order too', () => {
    mockApi({})
    renderWithProviders(<CompanyView company={company()} today={TODAY} />)
    expect(titles(column('work')).slice(0, 1)).toEqual(['People'])
    expect(titles(column('work'))).toContain('Deals')
    expect(titles(column('facts'))).toEqual(['About', 'Offices'])
    // In the page's own order, the work column comes before the facts column.
    expect(
      column('work').compareDocumentPosition(column('facts')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // The four boxes stay across the top, above both columns.
    const boxes = screen.getByText('Next lease end')
    expect(column('work').parentElement).not.toContainElement(boxes)
    expect(
      boxes.compareDocumentPosition(column('work')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('loads in the same two columns, so nothing jumps when the company arrives', () => {
    const { container } = renderWithProviders(<CompanyViewPending />)
    expect(container.querySelector('[class~="@container/company"]')).not.toBeNull()
    expect(
      container.querySelector('[class~="company-wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"]'),
    ).not.toBeNull()
  })

  it('breaks a long word in a call note, like a meeting link, so the page never scrolls sideways', () => {
    renderWithProviders(<CallNote text={`See https://example.test/${'a1b2c3'.repeat(60)}`} />)
    expect(screen.getByText(/^See https/)).toHaveClass('[overflow-wrap:anywhere]')
  })
})
