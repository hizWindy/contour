/**
 * The prep card's header answers (PLAN-V14 T2-3 and T2-5) and the script header with "Research
 * again" (T2-4), drawn on their own with test data. The whole card, with its requests, is tried in
 * companies.test.tsx.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type {
  CompanyDetail,
  PrepFacts,
  PrepOut,
  PrepScript,
  PrepSource,
  MyLastNote,
} from '@/api/types'
import { AI_MADE, CAN_LEAVE, EDITED_BY_YOU } from '@/components/ai-working'
import { followAiWork } from '@/test/ai-work'
import { factIdsShown } from '@/test/fact-ids'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { BeforeYouDial, type BeforeYouDialProps } from './before-you-dial'
import { SourcesContext } from './guide-sources'
import { ScriptHeader, type ScriptHeaderProps } from './script-header'

const TODAY = '2026-11-11'

const SOURCES: PrepSource[] = [
  {
    id: 'W1',
    kind: 'web',
    label: 'ABC Logistics wins contract',
    url: 'https://www.afr.com/abc',
    date: '2026-10-20',
  },
]

function company(changes: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    key: '101',
    source: 'hubspot',
    name: 'ABC Logistics',
    domain: null,
    website: null,
    city: 'Perth',
    state: 'WA',
    industry: null,
    staff: 300,
    linkedin_staff: null,
    description: null,
    owner: 'Levi',
    lifecycle_stage: null,
    last_talk: '2026-10-01',
    last_talk_note: null,
    next_lease_end: null,
    deal: 'none',
    hubspot_url: null,
    offices: [],
    deals: [],
    notes: [],
    people: [],
    calls: [],
    people_status: 'ready',
    lead: null,
    ...changes,
  }
}

function facts(changes: Partial<PrepFacts> = {}): PrepFacts {
  return {
    company_key: '101',
    company_name: 'ABC Logistics',
    city: 'Perth',
    industry: null,
    staff: 300,
    owner: 'Levi',
    deal: 'none',
    next_lease_end: null,
    last_talk: '2026-10-01',
    hubspot_url: null,
    person: { id: '201', name: 'Jason Reeds', title: 'Head of Operations' },
    phone: null,
    last_call: null,
    facts: [],
    people: [],
    people_status: 'ready',
    prep_enabled: true,
    names_ok: true,
    prep_cap_usd: '0.25',
    ...changes,
  }
}

function script(changes: Partial<PrepScript> = {}): PrepScript {
  return {
    still_there: 'yes',
    still_there_note: { text: 'Jason is still Head of Operations.', sources: ['W1'] },
    news: [{ text: 'ABC Logistics won a A$40M contract.', sources: ['W1'] }],
    opener: [],
    why_now: [],
    questions: [],
    if_they_say: [],
    goal: null,
    dropped: 0,
    ...changes,
  }
}

/** A query client that already knows this is the demo site, as the app's frame does. */
function demoClient() {
  const queryClient = createTestQueryClient()
  const me: SignIn = { state: 'off', demo: true }
  queryClient.setQueryData(queryKeys.auth.me(), me)
  return queryClient
}

function renderAnswers(changes: Partial<BeforeYouDialProps> = {}, demo = false) {
  const props: BeforeYouDialProps = {
    company: company(),
    facts: facts(),
    script: script(),
    checking: false,
    person: { id: '201', name: 'Jason Reeds' },
    today: TODAY,
    ...changes,
  }
  return renderWithProviders(
    <SourcesContext.Provider value={new Map(SOURCES.map((source) => [source.id, source]))}>
      <BeforeYouDial {...props} />
    </SourcesContext.Provider>,
    demo ? { queryClient: demoClient() } : {},
  )
}

describe('the answers in the card header', () => {
  it('shows Still there?, Last talk and News in one list, and no Connections yet', () => {
    renderAnswers()
    const list = screen.getByRole('list', { name: 'Before you dial' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent(/^Still there\?Still there/)
    expect(items[1]).toHaveTextContent(/^Last talk1 Oct 2026/)
    expect(items[2]).toHaveTextContent(/^NewsABC Logistics won a A\$40M contract\./)
    expect(screen.queryByText('Connections')).not.toBeInTheDocument()
    // No fact id in the row (PLAN-V32 T1-3): its popover says where an answer came from, in words.
    expect(factIdsShown(list)).toEqual([])
    expect(screen.getByRole('button', { name: /^News/ })).not.toHaveAccessibleName(/W1/)
  })

  it('shows Connections once it is asked for', () => {
    renderAnswers({ connections: true })
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByText('Waiting for the customer list.')).toBeInTheDocument()
  })

  it('opens an answer in full, with its source, by keyboard, and Esc closes it', async () => {
    const { user } = renderAnswers()
    await user.tab()
    const still = screen.getByRole('button', { name: /^Still there\?/ })
    expect(still).toHaveFocus()
    await user.keyboard('{Enter}')
    const full = await screen.findByRole('dialog', { name: 'Still there?' })
    expect(within(full).getByText('Jason is still Head of Operations.')).toBeInTheDocument()
    // Where it came from, in one plain line (PLAN-V32 T1-3), that opens its own list by keyboard:
    // the page, with its date and its link.
    const source = within(full).getByRole('button', { name: 'Source: Web page, 20 Oct' })
    await user.tab()
    expect(source).toHaveFocus()
    await user.keyboard('{Enter}')
    const list = await screen.findByRole('dialog', { name: 'Sources' })
    expect(within(list).getByText('Web page, 20 Oct')).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: /afr\.com/ })).toHaveAttribute(
      'href',
      'https://www.afr.com/abc',
    )
    expect(factIdsShown(document.body)).toEqual([])
    // Esc closes the list, then the answer, each giving the focus back.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Sources' })).not.toBeInTheDocument()
    expect(source).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(still).toHaveFocus()
  })

  it('says a person has left in Terracotta, with an icon and words', () => {
    renderAnswers({ script: script({ still_there: 'no' }) })
    const still = screen.getByRole('button', { name: /^Still there\?/ })
    expect(still).toHaveTextContent('Has left')
    expect(still.className).toContain('border-destructive')
  })

  it('says in one short line what is missing while call prep is off', () => {
    renderAnswers({ script: null, facts: facts({ prep_enabled: false }) })
    const still = screen.getByRole('button', { name: /^Still there\?/ })
    expect(still).toHaveTextContent('Not checked')
    expect(still).toHaveTextContent('Call prep is off.')
    const news = screen.getByRole('button', { name: /^News/ })
    expect(news).toHaveTextContent('Not checked')
    expect(news).toHaveTextContent('Call prep is off.')
  })

  it('on the demo site says a web check isn’t part of the demo, not "yet" (PLAN-V39 T4-3)', async () => {
    const { user } = renderAnswers({ script: null, facts: facts({ names_ok: false }) }, true)
    for (const name of [/^Still there\?/, /^News/]) {
      const answer = screen.getByRole('button', { name })
      expect(answer).toHaveTextContent('Not checked')
      expect(answer).toHaveTextContent('Not part of the demo.')
      expect(answer).not.toHaveTextContent('Claude')
    }
    await user.click(screen.getByRole('button', { name: /^Still there\?/ }))
    expect(await screen.findByText("A web check isn't part of the demo.")).toBeInTheDocument()
  })

  it('says names are off in a short line, and in full in the popover', async () => {
    const { user } = renderAnswers({ script: null, facts: facts({ names_ok: false }) })
    const still = screen.getByRole('button', { name: /^Still there\?/ })
    expect(still).toHaveTextContent("Names don't go to Claude yet.")
    await user.click(still)
    expect(
      await screen.findByText("Names don't go to Claude yet, so there is no web check."),
    ).toBeInTheDocument()
  })

  it('while call prep checks the web, says so in words, with what we already know (PLAN-V31 T1-3)', async () => {
    const { user } = renderAnswers({
      script: null,
      checking: true,
      company: company({
        people: [
          { id: '201', name: 'Jo Sample', title: null, phone: null, last_activity: '2026-10-12' },
        ],
        notes: [
          {
            text: 'Northwind opened a second warehouse in Perth.',
            date: '2026-10-03',
            found_by: 'lead_finder',
            url: null,
          },
        ],
      }),
    })
    // No grey box: each answer has words, and opens in full like any other.
    expect(document.querySelector('[data-slot=skeleton]')).toBeNull()
    const still = screen.getByRole('button', { name: /^Still there\?/ })
    expect(still).toHaveTextContent('Checking the web')
    expect(still).toHaveTextContent('Last HubSpot activity 12 Oct 2026.')
    // News: the Lead Finder's saved note meanwhile, as when there is no web check.
    const news = screen.getByRole('button', { name: /^News/ })
    expect(news).toHaveTextContent('Northwind opened a second warehouse in Perth.')
    expect(news).toHaveTextContent('Saved research, 3 Oct 2026')
    expect(screen.getByRole('button', { name: /^Last talk/ })).toHaveTextContent('1 Oct 2026')

    await user.click(news)
    expect(
      await screen.findByText(
        'Saved research, 3 Oct 2026. Call prep is checking the web for news.',
      ),
    ).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(still)
    expect(
      await screen.findByText('Call prep is checking the web. Last HubSpot activity 12 Oct 2026.'),
    ).toBeInTheDocument()
  })

  it('while call prep checks the web with nothing saved, both answers say it is checking', async () => {
    const { user } = renderAnswers({ script: null, checking: true })
    expect(document.querySelector('[data-slot=skeleton]')).toBeNull()
    expect(screen.getByRole('button', { name: /^Still there\?/ })).toHaveTextContent(
      /^Still there\?Checking the web$/,
    )
    const news = screen.getByRole('button', { name: /^News/ })
    expect(news).toHaveTextContent(/^NewsChecking the web$/)
    await user.click(news)
    expect(await screen.findByText('Call prep is checking the web for news.')).toBeInTheDocument()
  })

  it('with names off, call prep checks no web, so the answers say not checked while it writes', () => {
    renderAnswers({ script: null, checking: true, facts: facts({ names_ok: false }) })
    expect(screen.queryByText('Checking the web')).toBeNull()
    for (const name of [/^Still there\?/, /^News/]) {
      const answer = screen.getByRole('button', { name })
      expect(answer).toHaveTextContent('Not checked')
      expect(answer).toHaveTextContent("Names don't go to Claude yet.")
    }
  })

  it("once call prep's script is ready, its answers take the place of the checking words", () => {
    const sources = new Map(SOURCES.map((source) => [source.id, source]))
    const answers = (changes: Partial<BeforeYouDialProps>) => (
      <SourcesContext.Provider value={sources}>
        <BeforeYouDial
          company={company()}
          facts={facts()}
          script={null}
          checking
          person={{ id: '201', name: 'Jason Reeds' }}
          today={TODAY}
          {...changes}
        />
      </SourcesContext.Provider>
    )
    const { rerender } = renderWithProviders(answers({}))
    expect(screen.getAllByText('Checking the web')).toHaveLength(2)
    rerender(answers({ script: script(), checking: false }))
    expect(screen.queryByText('Checking the web')).toBeNull()
    expect(screen.getByRole('button', { name: /^Still there\?/ })).toHaveTextContent('Still there')
    expect(screen.getByRole('button', { name: /^News/ })).toHaveTextContent(
      'ABC Logistics won a A$40M contract.',
    )
  })

  it('asks for the switchboard on a cold call', () => {
    renderAnswers({ person: null })
    expect(screen.getByRole('button', { name: /^Who/ })).toHaveTextContent('Nobody named')
  })
})

describe("Last talk with the rep's own note (PLAN-V17 T3-7)", () => {
  // The rep's note from 10 Nov, 9:30 am in Melbourne, not in HubSpot yet.
  const NOTE: MyLastNote = {
    id: 'n1',
    summary: 'Jason says the Perth lease ends in June 2028.',
    called_at: '2026-11-09T22:30:00Z',
    outcome: 'Connected',
  }
  const HUBSPOT_CALL = {
    id: 'c1',
    called_at: '2026-11-03T01:00:00Z',
    hubspot_url: null,
    minutes: 4,
    note: null,
    outcome: 'Connected',
    owner: 'Levi',
    person: 'Jason Reeds',
  }

  function withNote(changes: Partial<PrepFacts> = {}): PrepFacts {
    return { ...facts({ last_call: HUBSPOT_CALL }), my_last_note: NOTE, ...changes }
  }

  function lastTalk() {
    return screen.getByRole('button', { name: /^Last talk/ })
  }

  it("shows my note when it is newer than HubSpot's last call, marked as not in HubSpot", async () => {
    const { user } = renderAnswers({ facts: withNote() })
    // The day in Melbourne, not in UTC (9 Nov there).
    expect(lastTalk()).toHaveTextContent(/^Last talk10 Nov 2026/)
    expect(lastTalk()).toHaveTextContent('Your note, not in HubSpot yet · Connected')
    expect(lastTalk()).not.toHaveTextContent('Levi')

    await user.click(lastTalk())
    const full = await screen.findByRole('dialog', { name: 'Last talk' })
    expect(within(full).getByText('10 Nov 2026, 1 day ago')).toBeInTheDocument()
    expect(full).toHaveTextContent('Your note, not in HubSpot yet. Outcome: Connected.')
    expect(
      within(full).getByText('Jason says the Perth lease ends in June 2028.'),
    ).toBeInTheDocument()
  })

  it('shows my note when HubSpot has no call, and leaves out an outcome it lacks', () => {
    renderAnswers({
      company: company({ last_talk: null }),
      facts: withNote({
        last_call: null,
        last_talk: null,
        my_last_note: { ...NOTE, outcome: null },
      }),
    })
    expect(lastTalk()).toHaveTextContent(/^Last talk10 Nov 2026/)
    expect(lastTalk()).toHaveTextContent(/Your note, not in HubSpot yet$/)
    expect(lastTalk()).not.toHaveTextContent('None on record')
  })

  it("shows HubSpot's last call as before when it is newer than my note", () => {
    renderAnswers({
      facts: withNote({ last_call: { ...HUBSPOT_CALL, called_at: '2026-11-10T03:00:00Z' } }),
    })
    expect(lastTalk()).toHaveTextContent(/^Last talk10 Nov 2026/)
    expect(lastTalk()).toHaveTextContent('Levi')
    expect(lastTalk()).not.toHaveTextContent('Your note')
  })

  it('counts my note as newer on the day HubSpot knows only the date of', () => {
    const sameDay = renderAnswers({
      company: company({ last_talk: '2026-11-10' }),
      facts: withNote({ last_call: null, last_talk: '2026-11-10' }),
    })
    expect(lastTalk()).toHaveTextContent('Your note, not in HubSpot yet')
    sameDay.unmount()

    renderAnswers({
      company: company({ last_talk: '2026-11-11' }),
      facts: withNote({ last_call: null, last_talk: '2026-11-11' }),
    })
    expect(lastTalk()).toHaveTextContent(/^Last talk11 Nov 2026/)
    expect(lastTalk()).not.toHaveTextContent('Your note')
  })

  it('looks as before with no note of mine', () => {
    renderAnswers({ facts: facts({ last_call: HUBSPOT_CALL }) })
    expect(lastTalk()).toHaveTextContent(/^Last talk3 Nov 2026/)
    expect(lastTalk()).not.toHaveTextContent('Your note')
  })
})

const MORE_SOURCES: PrepSource[] = [
  ...SOURCES,
  {
    id: 'W2',
    kind: 'web',
    label: 'New chief executive',
    url: 'https://example.com/ceo',
    date: '2026-03-02',
  },
  { id: 'W3', kind: 'web', label: 'An undated page', url: null, date: null },
]

function renderNews(changes: Partial<BeforeYouDialProps> = {}) {
  return renderWithProviders(
    <SourcesContext.Provider value={new Map(MORE_SOURCES.map((source) => [source.id, source]))}>
      <BeforeYouDial
        company={company()}
        facts={facts()}
        script={script()}
        checking={false}
        person={{ id: '201', name: 'Jason Reeds' }}
        today={TODAY}
        {...changes}
      />
    </SourcesContext.Provider>,
  )
}

describe('the News answer', () => {
  it('shows the newest item with its date and age, however old', () => {
    renderNews({
      script: script({
        news: [{ text: 'A contract won in June.', sources: ['W1'], date: '2026-06-14' }],
      }),
    })
    const news = screen.getByRole('button', { name: /^News/ })
    expect(news).toHaveTextContent('A contract won in June.')
    expect(news).toHaveTextContent('14 June 2026, 4 months ago')
    expect(news).not.toHaveTextContent('more')
  })

  it('says "No date" for an item whose pages have none', () => {
    renderNews({
      script: script({ news: [{ text: 'An old item.', sources: ['W3'], date: null }] }),
    })
    expect(screen.getByRole('button', { name: /^News/ })).toHaveTextContent('No date')
  })

  it('puts the others behind "+2 more", with each date and source in the popover', async () => {
    const { user } = renderNews({
      script: script({
        news: [
          { text: 'A new clinic opened.', sources: ['W1'], date: '2026-10-20' },
          { text: 'A new chief executive.', sources: ['W2'], date: '2026-03-02' },
          { text: 'An undated item.', sources: ['W3'], date: null },
        ],
      }),
    })
    const news = screen.getByRole('button', { name: /^News/ })
    expect(news).toHaveTextContent('20 Oct 2026, 3 weeks ago · +2 more')
    await user.click(news)
    const popover = await screen.findByRole('dialog', { name: 'News' })
    const items = within(popover).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    // The date once: each item's source line leaves it out (PLAN-V32 T1-3), and its list has it.
    expect(items[0]).toHaveTextContent(/^A new clinic opened\.20 Oct 2026, 3 weeks ago · Web page$/)
    expect(items[1]).toHaveTextContent('2 Mar 2026, 8 months ago · Web page')
    expect(items[2]).toHaveTextContent('No date · Web page')
    await user.click(within(items[1]).getByRole('button', { name: 'Source: Web page' }))
    const list = await screen.findByRole('dialog', { name: 'Sources' })
    expect(within(list).getByText('Web page, 2 Mar')).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: /example\.com/ })).toHaveAttribute(
      'href',
      'https://example.com/ceo',
    )
    expect(factIdsShown(document.body)).toEqual([])
  })

  it("falls back to the Lead Finder's newest saved note when the web found nothing", () => {
    renderNews({
      script: script({ news: [] }),
      company: company({
        notes: [
          {
            text: 'Plans a second Perth office.',
            date: '2026-10-03',
            found_by: 'lead_finder',
            url: null,
          },
        ],
      }),
    })
    const news = screen.getByRole('button', { name: /^News/ })
    expect(news).toHaveTextContent('Plans a second Perth office.')
    expect(news).toHaveTextContent('Saved research, 3 Oct 2026')
  })

  it('says "No news found" when there is no note either, and never names 90 days', () => {
    renderNews({ script: script({ news: [] }) })
    const news = screen.getByRole('button', { name: /^News/ })
    expect(news).toHaveTextContent('No news found')
    expect(news).toHaveTextContent('Nothing on the web or in saved research.')
    expect(document.body).not.toHaveTextContent(/90 days/)
  })
})

function made(changes: Partial<PrepOut> = {}): PrepOut {
  return {
    id: 'aaaaaaaa-1111-2222-3333-444444444444',
    company_key: '101',
    company_name: 'ABC Logistics',
    person: { id: '201', name: 'Jason Reeds', title: 'Head of Operations' },
    kind: 'person',
    trigger: 'person',
    status: 'ready',
    stage: 3,
    error: null,
    script: script(),
    sources: SOURCES,
    web_checked: true,
    reused: true,
    made_by: 'Tom',
    created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    finished_at: null,
    ...changes,
  }
}

/** Call prep's header. `followed`: the top bar follows its prep, the person's own. */
function renderHeader(changes: Partial<ScriptHeaderProps> = {}, followed = false, demo = false) {
  const onResearch = vi.fn()
  const props: ScriptHeaderProps = {
    madeFrom: 'claude',
    company: 'Northwind',
    prep: made(),
    enabled: true,
    namesOk: true,
    capUsd: '0.25',
    running: false,
    stage: 0,
    failed: false,
    onResearch,
    ...changes,
  }
  const queryClient = demo ? demoClient() : createTestQueryClient()
  if (followed && props.prep) followAiWork(queryClient, { kind: 'call_prep', id: props.prep.id })
  return { ...renderWithProviders(<ScriptHeader {...props} />, { queryClient }), onResearch }
}

/** The AI working piece's steps for Northwind's call prep, as a screen reader reads them. */
function prepSteps(): (string | null)[] {
  return within(screen.getByRole('list', { name: 'How researching Northwind is going' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
}

describe('a prep written before the research report (PLAN-V29 T3-4)', () => {
  it('says so, and that Research again uses the report; it never presses it by itself', () => {
    const { onResearch } = renderHeader({ beforeReport: true })
    expect(
      screen.getByText('Written before the research report. Research again to use it.'),
    ).toBeInTheDocument()
    expect(onResearch).not.toHaveBeenCalled()
  })

  it('only says so to someone who can’t research again, and nothing for the free script', () => {
    const first = renderHeader({ beforeReport: true, canResearch: false })
    expect(screen.getByText('Written before the research report.')).toBeInTheDocument()
    first.unmount()
    renderHeader({ beforeReport: true, madeFrom: 'hubspot', prep: undefined })
    expect(screen.queryByText(/Written before the research report/)).toBeNull()
  })
})

describe('"Research again" in the script header', () => {
  it('says what it does and what it costs, and a press asks for a new prep at once', async () => {
    const { user, onResearch } = renderHeader({
      prep: made({ style_used: { mine: false, team_notes: 3 } }),
    })
    expect(screen.getByRole('heading', { name: 'Sales script' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Made 2 days ago by Tom. Written with the team style.',
    )
    const again = screen.getByRole('button', { name: 'Research again' })
    expect(again).toHaveAccessibleDescription(
      'New news, a new "still there?" check and a new script. Costs up to US$0.25.',
    )
    again.focus()
    await user.keyboard('{Enter}')
    expect(onResearch).toHaveBeenCalledTimes(1)
  })

  it('names your style and the team style when both were used', () => {
    renderHeader({ prep: made({ style_used: { mine: true, team_notes: 2 } }) })
    expect(screen.getByRole('status')).toHaveTextContent('Written with the team style and yours.')
  })

  it('says when call prep searched ahead, and a date after a week', () => {
    const { unmount } = renderHeader({
      prep: made({ trigger: 'search_ahead', made_by: null, created_at: '2026-11-10T20:30:00Z' }),
    })
    expect(screen.getByRole('status')).toHaveTextContent(/^Searched ahead at .+\.$/)
    unmount()
    renderHeader({ prep: made({ created_at: '2026-10-03T01:00:00Z', made_by: 'Mia' }) })
    expect(screen.getByRole('status')).toHaveTextContent(/^Made on .+2026 by Mia\.$/)
  })

  it('is greyed out while call prep is off, and says an admin can switch it on', () => {
    renderHeader({ madeFrom: 'hubspot', prep: undefined, enabled: false })
    expect(screen.getByRole('status')).toHaveTextContent('Written from our HubSpot copy.')
    const again = screen.getByRole('button', { name: 'Research again' })
    expect(again).toBeDisabled()
    expect(again).toHaveAccessibleDescription(
      'Call scripts are switched off. The facts from HubSpot still show. An admin can switch them on.',
    )
  })

  it('waits, greyed out, until the facts say whether call prep is on', () => {
    renderHeader({ madeFrom: 'hubspot', prep: undefined, enabled: null, capUsd: null })
    expect(screen.getByRole('button', { name: 'Research again' })).toBeDisabled()
  })

  it('on the demo site the hint says a web check isn’t part of the demo (PLAN-V39 T4-3)', () => {
    renderHeader({ namesOk: false }, false, true)
    // The price stays as live words it: cost words are many places, left for one decision.
    expect(screen.getByRole('button', { name: 'Research again' })).toHaveAccessibleDescription(
      "A web check isn't part of the demo. Costs up to US$0.25.",
    )
  })

  it('says there is no web check while names stay off', () => {
    renderHeader({ namesOk: false })
    expect(screen.getByRole('button', { name: 'Research again' })).toHaveAccessibleDescription(
      "Names don't go to Claude yet, so there is no web check. Costs up to US$0.25.",
    )
  })

  it('shows "Researching…" with the shared AI working piece while it runs (PLAN-V31 T2-3)', () => {
    renderHeader({ madeFrom: 'hubspot', prep: undefined, running: true, stage: 1 })
    expect(screen.getByRole('button', { name: 'Researching…' })).toBeDisabled()
    expect(screen.getByText('Researching Northwind')).toBeInTheDocument()
    // Stage 1: the facts are read, and the web is checked now.
    expect(prepSteps()).toEqual([
      'Reading HubSpot, done',
      'Checking the web, in progress',
      'Writing the script, not yet',
    ])
    // Its own 3-step bar is gone.
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByText('Web check')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Written from our HubSpot copy until the new one is ready.',
    )
  })

  it('says what call prep reads, how long it usually takes, the wait and that you can leave', () => {
    renderHeader(
      {
        madeFrom: 'hubspot',
        prep: made({
          status: 'searching',
          stage: 1,
          stage_count: { what: 'news_items', count: 12 },
          usual_seconds: 40,
          waiting_ahead: 1,
        }),
        running: true,
        stage: 1,
      },
      true,
    )
    expect(screen.getByText('Reading 12 news items')).toBeInTheDocument()
    expect(screen.getByText('Usually about 40 seconds.')).toBeInTheDocument()
    expect(screen.getByText(CAN_LEAVE)).toBeInTheDocument()
    expect(screen.getByText('Waiting for Claude: 1 ahead of you.')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/loading/i)
  })

  it("promises no notice for a prep the top bar doesn't follow, like the morning search ahead's (PLAN-V31 choice 20)", () => {
    renderHeader({
      madeFrom: 'hubspot',
      prep: made({ status: 'searching', stage: 1, usual_seconds: 40 }),
      running: true,
      stage: 1,
    })
    expect(screen.getByText('Usually about 40 seconds.')).toBeInTheDocument()
    expect(screen.queryByText(CAN_LEAVE)).toBeNull()
  })

  it('leaves out the web check while names stay off: the stage counts past it', () => {
    renderHeader({ madeFrom: 'hubspot', prep: undefined, namesOk: false, running: true, stage: 2 })
    expect(prepSteps()).toEqual(['Reading HubSpot, done', 'Writing the script, in progress'])
  })

  it("marks Claude's script as AI's, or as yours once you changed a line (PLAN-V31 T2-5)", () => {
    const { unmount } = renderHeader()
    expect(screen.getByText(AI_MADE)).toBeInTheDocument()
    unmount()
    renderHeader({ edited: true })
    expect(screen.getByText(EDITED_BY_YOU)).toBeInTheDocument()
    expect(screen.queryByText(AI_MADE)).not.toBeInTheDocument()
  })

  it('puts no AI-made mark on the script written from our HubSpot copy', () => {
    renderHeader({ madeFrom: 'hubspot', prep: undefined })
    expect(document.querySelector('[data-slot=ai-made]')).toBeNull()
  })

  it('shows no piece once call prep is done', () => {
    renderHeader({ running: false, stage: 3 })
    expect(document.querySelector('[data-slot=ai-working]')).toBeNull()
  })

  it('says "Try again" after a failure', () => {
    renderHeader({ madeFrom: 'hubspot', prep: undefined, failed: true })
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })

  it('is full width under the title on a phone', () => {
    renderHeader()
    expect(screen.getByRole('button', { name: 'Research again' }).className).toContain(
      'max-sm:w-full',
    )
  })
})
