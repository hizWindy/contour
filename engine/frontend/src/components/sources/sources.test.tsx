/**
 * The plain source line (PLAN-V32 T1-2, choice 6): where an AI line came from, in words, never in
 * codes. The words first (one source, many of one kind, mixes, "and more", September, a year only
 * when it isn't this year), then the line itself (the list a click opens, the keyboard, what a
 * screen reader hears, safe links, HubSpot's links hidden for someone with no HubSpot user, and no
 * fact id anywhere). Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import { factIdsShown } from '@/test/fact-ids'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import {
  heardWords,
  opensHubSpot,
  plainSource,
  sourceEntries,
  sourceLineWords,
  SourceLine,
  type PlainSource,
  type SourceKind,
} from '.'

const TODAY = '2026-12-05'

function call(id: string, date: string, record = id): PlainSource {
  return {
    id,
    kind: 'call',
    date,
    url: `https://app.hubspot.com/contacts/1/record/0-48/${record}`,
  }
}

function fact(id: string, kind: SourceKind, date: string | null = null, url: string | null = null) {
  return { id, kind, date, url } satisfies PlainSource
}

const TEN_CALLS: PlainSource[] = [
  '2026-09-08',
  '2026-09-21',
  '2026-10-01',
  '2026-10-07',
  '2026-10-14',
  '2026-10-20',
  '2026-10-28',
  '2026-10-30',
  '2026-11-01',
  '2026-11-02',
].map((date, index) => call(`C${index + 1}`, date))

describe('the words of a source line', () => {
  it('names one source, with its date where the date names it', () => {
    expect(sourceLineWords([call('C1', '2026-11-02')], TODAY)).toBe('Call, 2 Nov')
    expect(sourceLineWords([fact('W1', 'web', '2026-11-14', 'https://example.com/a')], TODAY)).toBe(
      'Web page, 14 Nov',
    )
    expect(sourceLineWords([fact('R1', 'report', '2026-12-02')], TODAY)).toBe(
      'Research report, 2 Dec',
    )
    expect(sourceLineWords([fact('M1', 'memory', '2026-10-03')], TODAY)).toBe('Saved note, 3 Oct')
  })

  it("never dates the deal, its checks, HubSpot or the Lead Finder card: theirs is a fact's date", () => {
    expect(sourceLineWords([fact('F1', 'deal', '2026-11-30')], TODAY)).toBe('HubSpot deal')
    expect(sourceLineWords([fact('F3', 'checks', '2026-11-30')], TODAY)).toBe('Deal checks')
    expect(sourceLineWords([fact('H1', 'hubspot', '2026-11-30')], TODAY)).toBe('HubSpot')
    expect(sourceLineWords([fact('L1', 'lead', '2026-11-30')], TODAY)).toBe('Lead Finder card')
  })

  it('says the year only when it is not this year, and Sep, never Sept', () => {
    expect(sourceLineWords([call('C1', '2025-11-02')], TODAY)).toBe('Call, 2 Nov 2025')
    expect(sourceLineWords([call('C1', '2026-09-09')], TODAY)).toBe('Call, 9 Sep')
    expect(sourceLineWords(TEN_CALLS, TODAY)).toBe('From 10 calls, 8 Sep to 2 Nov')
  })

  it('says many of one kind once, with the span of their dates', () => {
    expect(sourceLineWords(TEN_CALLS, TODAY)).toBe('From 10 calls, 8 Sep to 2 Nov')
    expect(
      sourceLineWords(
        [
          fact('W1', 'web', '2026-11-14', 'https://example.com/a'),
          fact('W2', 'web', '2026-10-02', 'https://example.com/b'),
        ],
        TODAY,
      ),
    ).toBe('From 2 web pages, 2 Oct to 14 Nov')
  })

  it('counts the facts of one call, one page or the deal as one source', () => {
    // Two facts from the same call record: one call.
    expect(
      sourceLineWords([call('C1', '2026-11-02', '9'), call('C2', '2026-11-02', '9')], TODAY),
    ).toBe('Call, 2 Nov')
    expect(
      sourceLineWords([fact('F1', 'deal'), fact('F2', 'deal'), fact('F4', 'deal')], TODAY),
    ).toBe('HubSpot deal')
    // The report's facts share its day: one report, with its date.
    expect(
      sourceLineWords(
        [fact('R1', 'report', '2026-12-02'), fact('R2', 'report', '2026-12-02')],
        TODAY,
      ),
    ).toBe('Research report, 2 Dec')
    // Facts of mixed dates: the source keeps no date of its own.
    expect(
      sourceLineWords(
        [fact('R1', 'report', '2026-12-02'), fact('R2', 'report', '2026-08-02')],
        TODAY,
      ),
    ).toBe('Research report')
  })

  it('names a mix of kinds in one set order, with no dates', () => {
    expect(
      sourceLineWords(
        [
          call('C1', '2026-11-02'),
          fact('F1', 'deal'),
          call('C2', '2026-10-01'),
          call('C3', '2026-09-09'),
        ],
        TODAY,
      ),
    ).toBe('From the HubSpot deal and 3 calls')
    expect(
      sourceLineWords([call('C1', '2026-11-02'), fact('F3', 'checks'), fact('F1', 'deal')], TODAY),
    ).toBe('From the HubSpot deal, the deal checks and a call')
  })

  it('names at most 3 kinds, then says "and more"', () => {
    expect(
      sourceLineWords(
        [
          fact('W1', 'web', '2026-11-14', 'https://example.com/a'),
          call('C1', '2026-11-02'),
          fact('F3', 'checks'),
          fact('F1', 'deal'),
        ],
        TODAY,
      ),
    ).toBe('From the HubSpot deal, the deal checks, a call and more')
  })

  it('leaves the date out where the text around it says it already, like a news item', () => {
    expect(sourceLineWords([call('C1', '2026-11-02')], TODAY, false)).toBe('Call')
    expect(sourceLineWords(TEN_CALLS, TODAY, false)).toBe('From 10 calls')
    expect(
      sourceLineWords([fact('W1', 'web', '2026-11-14', 'https://example.com/a')], TODAY, false),
    ).toBe('Web page')
  })

  it("takes a page's own source in the plain shape: kind, date and link, never its label", () => {
    const fromPrep = {
      id: 'F11',
      kind: 'call' as const,
      label: 'HubSpot call, 1 Oct 2026',
      date: '2026-10-01',
      url: null,
    }
    expect(plainSource(fromPrep)).toEqual({
      id: 'F11',
      kind: 'call',
      date: '2026-10-01',
      url: null,
    })
  })

  it("keeps who talked on a deal review's call, and the deal checks as their own kind", () => {
    // The deal review sends `who` since PLAN-V32 T2-3; an older review sends none, or null
    const fromReview = {
      id: 'C1',
      kind: 'call' as const,
      label: 'HubSpot call, 2 Nov 2026',
      date: '2026-11-02',
      url: null,
      who: ' Priya Nair with Dana Reid ',
    }
    expect(plainSource(fromReview)).toEqual({
      id: 'C1',
      kind: 'call',
      date: '2026-11-02',
      url: null,
      who: 'Priya Nair with Dana Reid',
    })
    expect(plainSource({ ...fromReview, who: null })).not.toHaveProperty('who')
    expect(plainSource({ ...fromReview, who: '  ' })).not.toHaveProperty('who')
    expect(sourceEntries([plainSource(fromReview)])[0]?.who).toBe('Priya Nair with Dana Reid')
    const checks = plainSource({ id: 'F3', kind: 'checks', date: null, url: null })
    expect(sourceLineWords([checks], TODAY)).toBe('Deal checks')
  })

  it('has no line when the AI line cites nothing', () => {
    expect(sourceLineWords([], TODAY)).toBeNull()
  })

  it('says a kind it has no words for yet plainly', () => {
    const later = { ...fact('X1', 'call', '2026-11-02'), kind: 'podcast' as SourceKind }
    expect(sourceLineWords([later], TODAY)).toBe('Source, 2 Nov')
  })

  it('gives a screen reader the line after "Source:"', () => {
    expect(heardWords('From 10 calls, 8 Sep to 2 Nov')).toBe(
      'Source: from 10 calls, 8 Sep to 2 Nov',
    )
    expect(heardWords('Call, 2 Nov')).toBe('Source: Call, 2 Nov')
  })

  it('lists each source once, newest first inside a kind, and keeps no fact id', () => {
    const entries = sourceEntries([
      call('C1', '2026-09-08', '1'),
      fact('F1', 'deal'),
      call('C2', '2026-11-02', '2'),
      call('C3', '2026-09-08', '1'),
    ])
    expect(entries.map((entry) => [entry.kind, entry.date])).toEqual([
      ['deal', null],
      ['call', '2026-11-02'],
      ['call', '2026-09-08'],
    ])
    expect(JSON.stringify(entries)).not.toMatch(/"[CF]\d"/)
  })

  it('knows a link that opens HubSpot', () => {
    expect(opensHubSpot('call', 'https://app.hubspot.com/contacts/1/record/0-48/9')).toBe(true)
    expect(opensHubSpot('web', 'https://app.hubspot.com/contacts/1/company/201')).toBe(true)
    expect(opensHubSpot('web', 'https://example.com/news')).toBe(false)
    expect(opensHubSpot('web', 'not a link')).toBe(false)
  })
})

function signedInAs(hubspot: 'linked' | 'none'): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: '22222222-3333-4444-5555-666666666666',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: 'Sales',
      role: 'staff',
      apps: ['deals'],
      features: [],
      hubspot,
    },
  }
}

function renderLine(sources: PlainSource[], hubspot: 'linked' | 'none' = 'linked') {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signedInAs(hubspot))
  return renderWithProviders(
    <p>
      Book a site walk with the CFO.
      <SourceLine sources={sources} today={TODAY} />
    </p>,
    { queryClient },
  )
}

const MIXED: PlainSource[] = [
  { ...call('C1', '2026-11-02', '9'), who: 'Priya Nair with Dana Reid' },
  call('C2', '2026-11-02', '9'),
  call('C3', '2026-09-09', '7'),
  fact('F1', 'deal', null, 'https://app.hubspot.com/contacts/1/record/0-3/501'),
  fact('W1', 'web', '2026-11-14', 'https://example.com/northwind-moves'),
]

describe('the source line', () => {
  it('is one quiet button a screen reader hears as "Source: ..."', () => {
    renderLine(TEN_CALLS)
    const line = screen.getByRole('button', { name: 'Source: from 10 calls, 8 Sep to 2 Nov' })
    expect(line).toHaveTextContent('From 10 calls, 8 Sep to 2 Nov')
    expect(line).toHaveAttribute('aria-haspopup', 'dialog')
  })

  it('opens the list on a click: each source once, its date, who talked and its link', async () => {
    const { user } = renderLine(MIXED)
    await user.click(screen.getByRole('button', { name: /^Source: from the HubSpot deal/ }))

    const list = screen.getByRole('dialog', { name: 'Sources' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((item) => item.firstChild?.textContent)).toEqual([
      'HubSpot deal',
      'Call, 2 Nov',
      'Call, 9 Sep',
      'Web page, 14 Nov',
    ])
    expect(items[1]).toHaveTextContent('Priya Nair with Dana Reid')

    const links = within(list).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://app.hubspot.com/contacts/1/record/0-3/501',
      'https://app.hubspot.com/contacts/1/record/0-48/9',
      'https://app.hubspot.com/contacts/1/record/0-48/7',
      'https://example.com/northwind-moves',
    ])
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    }
    expect(links[1]).toHaveTextContent('Open in HubSpot(app.hubspot.com)')
    expect(links[3]).toHaveTextContent(/^example\.com/)
  })

  it('opens with Enter and closes with Esc, giving the focus back', async () => {
    const { user } = renderLine(MIXED)
    await user.tab()
    const line = screen.getByRole('button', { name: /^Source:/ })
    expect(line).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog', { name: 'Sources' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Sources' })).not.toBeInTheDocument()
    expect(line).toHaveFocus()
  })

  it("hides every HubSpot link for someone with no HubSpot user, and keeps the web page's", async () => {
    const { user } = renderLine(MIXED, 'none')
    await user.click(screen.getByRole('button', { name: /^Source:/ }))

    const list = screen.getByRole('dialog', { name: 'Sources' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['https://example.com/northwind-moves'])
    expect(within(list).queryByText(/Open in HubSpot/)).not.toBeInTheDocument()
  })

  it('never turns an address that is not a plain web address into a link', async () => {
    const { user } = renderLine([fact('W1', 'web', '2026-11-14', 'javascript:alert(1)')])
    await user.click(screen.getByRole('button', { name: 'Source: Web page, 14 Nov' }))
    expect(within(screen.getByRole('dialog')).queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows no fact id, on the line or in the list', async () => {
    const { user } = renderLine(MIXED)
    expect(factIdsShown(document.body)).toEqual([])
    await user.click(screen.getByRole('button', { name: /^Source:/ }))
    expect(screen.getByRole('dialog', { name: 'Sources' })).toBeInTheDocument()
    expect(factIdsShown(document.body)).toEqual([])
  })

  it('can leave the date to the text around it, and the list still dates each source', async () => {
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), signedInAs('linked'))
    const { user } = renderWithProviders(
      <p>
        14 Nov 2026, 3 weeks ago ·{' '}
        <SourceLine
          sources={[fact('W1', 'web', '2026-11-14', 'https://example.com/northwind-moves')]}
          today={TODAY}
          dates={false}
          className="inline-flex"
        />
      </p>,
      { queryClient },
    )
    await user.click(screen.getByRole('button', { name: 'Source: Web page' }))
    expect(
      within(screen.getByRole('dialog', { name: 'Sources' })).getByText('Web page, 14 Nov'),
    ).toBeInTheDocument()
  })

  it('draws nothing when the AI line cites nothing', () => {
    renderLine([])
    expect(screen.queryByRole('button', { name: /^Source:/ })).not.toBeInTheDocument()
  })
})

describe('the fact id check itself', () => {
  function element(tag: string, text: string, attributes: Record<string, string> = {}) {
    const node = document.createElement(tag)
    node.textContent = text
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
    return node
  }

  it('finds an id in text, in a name and in a hint', () => {
    const root = document.createElement('div')
    root.append(
      element('p', 'Book a site walk. C1'),
      element('button', 'x', { 'aria-label': 'Source: F3' }),
      element('span', 'y', { title: 'R1' }),
      element('img', '', { alt: 'W2' }),
    )
    expect(factIdsShown(root)).toEqual(['C1', 'F3', 'R1', 'W2'])
  })

  it('finds nothing in plain words, a year or a short word', () => {
    const root = document.createElement('div')
    root.append(
      element('p', 'From the HubSpot deal and 3 calls, 8 Sep to 2 Nov 2025. CFO, F&B, W.A.'),
    )
    expect(factIdsShown(root)).toEqual([])
  })
})
