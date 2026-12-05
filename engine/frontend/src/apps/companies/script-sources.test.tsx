/**
 * Where call prep's script came from (PLAN-V32 T1-3, choice 7): one plain source line for each part
 * of the script, built from every source its lines cite, not a chip or a line per sentence (TBC at
 * the look). A click lists each source with its date and link. No fact id shows. The free script,
 * written from our copy, cites nothing, so it has none. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PrepScript, PrepSource } from '@/api/types'
import { factIdsShown } from '@/test/fact-ids'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { detail, JASON, TODAY } from './guide-fixtures'
import { SourcesContext } from './guide-sources'
import { buildGuide, guideFromPrep, type CallGuide } from './playbook'
import { SalesScript } from './sales-script'

const SOURCES: PrepSource[] = [
  { id: 'F7', kind: 'hubspot', label: 'HubSpot: Perth office', url: null, date: null },
  {
    id: 'F11',
    kind: 'call',
    label: 'HubSpot call, 1 Oct 2026',
    url: 'https://app.hubspot.com/contacts/1/record/0-48/11',
    date: '2026-10-01',
  },
  {
    id: 'F12',
    kind: 'call',
    label: 'HubSpot call, 9 Sep 2026',
    url: 'https://app.hubspot.com/contacts/1/record/0-48/12',
    date: '2026-09-09',
  },
  {
    id: 'W1',
    kind: 'web',
    label: 'Northwind moves its head office',
    url: 'https://example.com/northwind',
    date: '2026-11-02',
  },
  {
    id: 'R1',
    kind: 'report',
    label: 'Research report: sign',
    url: 'https://news.example.com/northwind-hiring',
    date: '2026-10-12',
  },
]

const SCRIPT = {
  still_there: 'yes',
  still_there_note: null,
  news: [],
  opener: [
    { text: 'Hi Dana, we spoke on 1 Oct about Perth.', sources: ['F11'] },
    { text: 'I saw Northwind is moving its head office.', sources: ['W1'] },
  ],
  why_now: [
    { text: 'The Perth lease ends in June 2027.', sources: ['F7'] },
    { text: 'You talked about growth on 9 Sep and again on 1 Oct.', sources: ['F12', 'F11'] },
    { text: 'They are hiring 40 people.', sources: ['R1'] },
  ],
  questions: [{ text: 'Renew or move?', sources: ['F7'], follow_ups: [] }],
  if_they_say: [
    { they_say: "We're not ready yet.", answer: { text: 'Fair. When?', sources: ['F7'] } },
  ],
  goal: { text: 'Book a site visit in Perth.', sources: ['F7', 'W1'] },
  dropped: 0,
} as unknown as PrepScript

const CLAUDES = guideFromPrep(SCRIPT, new Map(SOURCES.map((source) => [source.id, source.label])))

function renderScript(guide: CallGuide) {
  // The script asks the server for nothing it needs here: every request is a quiet 404.
  mockApi({})
  return renderWithProviders(
    <SourcesContext.Provider value={new Map(SOURCES.map((source) => [source.id, source]))}>
      <SalesScript guide={guide} />
    </SourcesContext.Provider>,
  )
}

/** The script's five parts, in order: Opener, Why now, Guided questions, If they say, Goal. */
function parts(): HTMLElement[] {
  const steps = screen.getByRole('list', { name: 'The call, step by step' })
  return [...steps.children].filter((child): child is HTMLElement => child instanceof HTMLElement)
}

describe("call prep's script, with where it came from", () => {
  it('has one plain source line for each part, built from every source its lines cite', () => {
    renderScript(CLAUDES)
    const lines = parts().map((part) =>
      within(part)
        .getAllByRole('button', { name: /^Source:/ })
        .map((button) => button.textContent),
    )
    expect(lines).toEqual([
      ['From a call and a web page'],
      ['From HubSpot, 2 calls and the research report'],
      ['HubSpot'],
      ['HubSpot'],
      ['From HubSpot and a web page'],
    ])
    expect(factIdsShown(document.body)).toEqual([])
  })

  it('lists each source of a part once, with its date and link, on a click', async () => {
    const { user } = renderScript(CLAUDES)
    const whyNow = parts()[1]
    if (!whyNow) throw new Error('No Why now')
    await user.click(
      within(whyNow).getByRole('button', {
        name: 'Source: from HubSpot, 2 calls and the research report',
      }),
    )
    const list = screen.getByRole('dialog', { name: 'Sources' })
    const names = within(list)
      .getAllByRole('listitem')
      .map((item) => item.firstChild?.textContent)
    // A date shows once, from the source's own date (never its label), and the year only when it
    // isn't this year.
    expect(names).toHaveLength(4)
    expect(names[0]).toBe('HubSpot')
    expect(names[1]).toMatch(/^Call, 1 Oct( 2026)?$/)
    expect(names[2]).toMatch(/^Call, 9 Sep( 2026)?$/)
    expect(names[3]).toMatch(/^Research report, 12 Oct( 2026)?$/)
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      'https://app.hubspot.com/contacts/1/record/0-48/11',
      'https://app.hubspot.com/contacts/1/record/0-48/12',
      'https://news.example.com/northwind-hiring',
    ])
    expect(factIdsShown(document.body)).toEqual([])
  })

  it("shows no source's label under Claude's lines, so a date shows once", () => {
    renderScript(CLAUDES)
    // The labels ("HubSpot call, 1 Oct 2026", "Research report: sign") only pick each line's
    // icon: the part's plain source line says where it came from (PLAN-V32 choice 6).
    for (const source of SOURCES) expect(screen.queryByText(source.label)).toBeNull()
    expect(screen.queryByText(/1 Oct 2026/)).toBeNull()
  })

  it('has no source line for the free script, whose lines cite nothing', () => {
    const free = buildGuide({ company: detail(), person: JASON, caller: 'Mia', today: TODAY })
    renderScript(free)
    expect(parts()).toHaveLength(5)
    expect(screen.queryByRole('button', { name: /^Source:/ })).not.toBeInTheDocument()
  })
})
