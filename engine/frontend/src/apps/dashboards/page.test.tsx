/**
 * The Reporting tab (PLAN-V30 T3-1 and T4-1; named Reporting by PLAN-V31 T3-1) against a fake
 * server (`fake-server.ts`): one module opens straight on it with no switcher, two or more get tabs
 * with Overview first, the star is saved at once with Undo, whose numbers stays in the address,
 * Just me is greyed out with the server's reason, each error and empty state says what to do in
 * plain words, and the BD pipeline shows its question, numbers, funnel and Do next, each button
 * going to a flow the website has. Nothing is sent on its own. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { keepCardDraft } from '@/apps/assistant/card/drafts'
import { closeCard, openedCard, type CardRequest } from '@/apps/assistant/card/store'
import { asLaptop, asPhone } from '@/test/screen'
import { stopDrafts } from './draft-queue'
import { asked, meAs, problem, WORDS } from './fake-server'
import {
  BD,
  BD_MODULE,
  FIRST_MEETINGS,
  FUNNEL,
  listOf,
  NOTICE,
  OVERVIEW,
  OVERVIEW_MODULE,
  PRE_READ_ROW,
  SALES_MODULE,
} from './fixtures'
import { ADMIN, LAZY, renderAt, shown } from './test-page'

/** The BD pipeline, drawn: its question card is there. */
async function bdShown() {
  return shown(BD.question)
}

function openDraft(): CardRequest | null {
  return openedCard()
}

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('which dashboards, on %s', (_width, size) => {
  it('opens straight on the one dashboard there is, with no switcher', async () => {
    size()
    const { router, server } = renderAt('/reporting', { list: listOf([BD_MODULE]) })
    expect(
      await screen.findByRole('heading', { level: 1, name: 'BD pipeline' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/reporting/bd')
    expect(router.state.historyAction).toBe('REPLACE')
    expect(screen.queryByRole('navigation', { name: 'Reporting' })).toBeNull()
    expect(screen.queryByRole('button', { name: /first$/ })).toBeNull()
    await bdShown()
    expect(asked(server, 'GET', '/dashboards/bd').map((one) => one.search)).toEqual(['?scope=team'])
  })

  it('shows two or more as tabs, Overview first, each with its status, and the open one marked', async () => {
    size()
    renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE]),
    })
    const tabs = within(
      await screen.findByRole('navigation', { name: 'Reporting' }, { timeout: LAZY }),
    )
    const links = tabs.getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/reporting/overview',
      '/reporting/bd',
      '/reporting/sales',
    ])
    expect(links[0]).toHaveAccessibleName('Overview, On track')
    expect(links[1]).toHaveAccessibleName('BD pipeline, Behind, 2 need a look')
    expect(links[2]).toHaveAccessibleName('Sales pipeline, Watch, 1 needs a look')
    expect(links[1]).toHaveAttribute('aria-current', 'page')
    // With tabs, they name the open dashboard, as Admin's do.
    expect(screen.getByRole('heading', { level: 1, name: 'Reporting' })).toBeInTheDocument()
    await bdShown()
  })
})

describe('a module this website hasn’t built', () => {
  it.each([['/reporting/claims'], ['/reporting/nothing-here']])(
    'says so plainly at %s, and is never asked for',
    async (path) => {
      const { server } = renderAt(path, { list: listOf([BD_MODULE, SALES_MODULE]) })
      expect(
        await screen.findByRole(
          'heading',
          { name: "This dashboard isn't built yet" },
          { timeout: LAZY },
        ),
      ).toBeInTheDocument()
      expect(screen.getByText('Go back to Reporting to pick one that is.')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Go to Reporting' })).toHaveAttribute(
        'href',
        '/reporting',
      )
      // The tabs still lead to the ones that are built.
      expect(await screen.findByRole('navigation', { name: 'Reporting' })).toBeInTheDocument()
      // Neither is asked of the server, at its own address there.
      expect(asked(server, 'GET', path.replace('/reporting', '/dashboards'))).toEqual([])
    },
  )

  it('says the same when the server answers that it isn’t built', async () => {
    renderAt('/reporting/bd', {
      list: listOf([BD_MODULE]),
      modules: {
        bd: problem(404, WORDS.notFound.title, WORDS.notFound.detail, 'dashboard_not_found'),
      },
    })
    expect(
      await screen.findByRole(
        'heading',
        { name: "This dashboard isn't built yet" },
        { timeout: LAZY },
      ),
    ).toBeInTheDocument()
  })
})

describe('the star', () => {
  it('makes the open dashboard open first at once, with Undo, and keeps it', async () => {
    const { user, server } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE]),
    })
    const star = await screen.findByRole(
      'button',
      { name: 'Open BD pipeline first' },
      { timeout: LAZY },
    )
    expect(star).toHaveAttribute('aria-pressed', 'false')
    await user.click(star)
    expect(star).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('BD pipeline opens first.')).toBeInTheDocument()
    expect(asked(server, 'PUT', '/dashboards/star').map((one) => one.body)).toEqual([
      { module: 'bd' },
    ])
    expect(server.star).toBe('bd')
    // The tab that opens first carries a filled star, for a screen reader too.
    expect(screen.getByRole('link', { name: /^BD pipeline.*opens first/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(asked(server, 'PUT', '/dashboards/star').map((one) => one.body)).toEqual([
        { module: 'bd' },
        { module: null },
      ])
    })
    await waitFor(() => {
      expect(star).toHaveAttribute('aria-pressed', 'false')
    })
    // The toast leaves on a timer of sonner's own: let it finish inside the test.
    await waitFor(() => {
      expect(screen.queryByText('BD pipeline opens first.')).not.toBeInTheDocument()
    })
  })

  it('goes back, and says why, when the server keeps no star', async () => {
    const { user } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE]),
      star: problem(409, WORDS.noAccount.title, WORDS.noAccount.detail, 'no_account'),
    })
    const star = await screen.findByRole(
      'button',
      { name: 'Open BD pipeline first' },
      { timeout: LAZY },
    )
    await user.click(star)
    expect(await screen.findByText(WORDS.noAccount.title)).toBeInTheDocument()
    await waitFor(() => {
      expect(star).toHaveAttribute('aria-pressed', 'false')
    })
  })

  it('isn’t offered while nobody can be signed in', async () => {
    renderAt('/reporting/bd', { list: listOf([OVERVIEW_MODULE, BD_MODULE], { can_star: false }) })
    await screen.findByRole('navigation', { name: 'Reporting' }, { timeout: LAZY })
    expect(screen.queryByRole('button', { name: /first$/ })).toBeNull()
  })

  it('opens on the Overview when the server lists it first', async () => {
    const { router } = renderAt('/reporting', {
      list: listOf([OVERVIEW_MODULE, BD_MODULE, SALES_MODULE]),
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/reporting/overview')
    })
    await shown(OVERVIEW.question)
  })

  it('opens on the starred dashboard from the tab’s own address', async () => {
    const { router } = renderAt('/reporting', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE], { star: 'bd' }),
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/reporting/bd')
    })
    await bdShown()
  })
})

describe('whose numbers', () => {
  it('keeps Just me in the address, asks for my numbers, and the tabs keep it', async () => {
    const { user, router, server } = renderAt('/reporting/bd', {
      me: ADMIN,
      list: listOf([OVERVIEW_MODULE, BD_MODULE]),
    })
    await bdShown()
    const scope = screen.getByRole('radiogroup', { name: 'Whose numbers' })
    expect(within(scope).getByRole('radio', { name: 'Whole team' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await user.click(within(scope).getByRole('radio', { name: 'Just me' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?scope=me')
    })
    expect(
      await screen.findByRole('heading', { name: 'My first meetings, week by week' }),
    ).toBeInTheDocument()
    expect(asked(server, 'GET', '/dashboards/bd').map((one) => one.search)).toEqual([
      '?scope=team',
      '?scope=me',
    ])
    expect(screen.getByRole('link', { name: /^Overview/ })).toHaveAttribute(
      'href',
      '/reporting/overview?scope=me',
    )
  })

  it('greys out Just me without a HubSpot user, and says why beside it', async () => {
    const note =
      "Your account isn't linked to a HubSpot user yet, so Just me can't pick out your numbers. Ask Al Sample to link it in People. Whole team still shows."
    renderAt('/reporting/bd', {
      me: meAs('staff', ['dashboards.bd'], 'not_set'),
      list: listOf([BD_MODULE], { just_me: false, just_me_note: note }),
    })
    await bdShown()
    const scope = screen.getByRole('radiogroup', { name: 'Whose numbers' })
    expect(within(scope).getByRole('radio', { name: 'Just me' })).toBeDisabled()
    expect(scope).toHaveAccessibleDescription(note)
    expect(screen.getByText(note)).toBeInTheDocument()
  })

  it('says plainly when Just me is refused, and goes back to the whole team in one click', async () => {
    const { user, router } = renderAt('/reporting/bd?scope=me', {
      list: listOf([BD_MODULE]),
      modules: {
        bd: (scope) =>
          scope === 'me'
            ? problem(409, WORDS.noLink.title, WORDS.noLink.detail, 'no_hubspot_link')
            : BD,
      },
    })
    expect(
      await screen.findByRole('heading', { name: WORDS.noLink.title }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(screen.getAllByText(WORDS.noLink.detail).length).toBeGreaterThan(0)
    await user.click(screen.getAllByRole('button', { name: 'Show the whole team' })[0])
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    await bdShown()
  })

  it('dims the numbers on screen while the other scope’s are counted', async () => {
    // My numbers never come: the team's stay on screen, dimmed, until they would.
    const { user } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]), stall: ['bd:me'] })
    await bdShown()
    expect(document.querySelector('[data-slot=dashboard-body]')).not.toHaveAttribute('aria-busy')
    await user.click(screen.getByRole('radio', { name: 'Just me' }))
    await waitFor(() => {
      expect(document.querySelector('[data-slot=dashboard-body]')).toHaveAttribute(
        'aria-busy',
        'true',
      )
    })
    expect(screen.getByText(NOTICE)).toBeInTheDocument()
  })
})

describe('the errors and empty states, in plain words', () => {
  it('says a dashboard isn’t open to me, and who to ask', async () => {
    renderAt('/reporting/bd', {
      me: meAs('staff', ['dashboards.sales']),
      list: listOf([SALES_MODULE]),
      modules: {
        bd: problem(403, WORDS.forbidden.title, WORDS.forbidden.detail, 'feature_not_allowed'),
      },
    })
    expect(
      await screen.findByRole('heading', { name: 'Not open to you' }, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("You don't have access to BD pipeline. Ask Al Sample to turn it on."),
    ).toBeInTheDocument()
  })

  it('shows the error box, with Try again, when the count fails', async () => {
    renderAt('/reporting/bd', {
      list: listOf([BD_MODULE]),
      modules: { bd: problem(500, 'Something went wrong on our side', 'Try again.') },
    })
    expect(
      await screen.findByText("The dashboard couldn't be loaded.", {}, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('says so when no dashboard is open to me yet', async () => {
    renderAt('/reporting', {
      me: meAs('staff', ['dashboards.overview']),
      list: listOf([], { opens: null }),
    })
    expect(
      await screen.findByRole(
        'heading',
        { name: 'No dashboards to show you yet' },
        { timeout: LAZY },
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'The ones you have a tick for are still being built. Ask Al Sample if you need another.',
      ),
    ).toBeInTheDocument()
  })

  it('shows the dashboard’s shape while it is counted, and says so to a screen reader', async () => {
    renderAt('/reporting/bd', { list: listOf([BD_MODULE]), stall: ['bd'] })
    expect(
      await screen.findByText('Counting the dashboard.', {}, { timeout: LAZY }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'BD pipeline' })).toBeInTheDocument()
  })

  it('says there were no new leads, and nothing to do, in the serif voice', async () => {
    const empty = {
      ...BD,
      charts: [
        {
          ...FUNNEL,
          biggest_drop: null,
          draft_all: null,
          steps: FUNNEL.steps.map((step) => ({
            ...step,
            count: 0,
            stopped: 0,
            rows: [],
            rows_total: 0,
          })),
        },
      ],
      do_next: [],
    }
    renderAt('/reporting/bd', { list: listOf([BD_MODULE]), modules: { bd: empty } })
    await bdShown()
    expect(screen.getByText('No new leads in the last 30 days.')).toHaveClass('font-serif')
    expect(screen.getByText('Nothing needs a next step right now.')).toHaveClass('font-serif')
  })
})

describe('the BD pipeline', () => {
  it('answers its question, says when it was counted and how, then its four numbers', async () => {
    renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    const question = await bdShown()
    expect(question).toHaveTextContent(
      'Not yet. 3 of 8 first meetings booked. Leads stall after the first call.',
    )
    expect(within(question).getByText('Not yet.')).toHaveClass('font-semibold')
    expect(within(question).getByText(/^Counted (at|on) .*7:02 am\.$/)).toBeInTheDocument()
    expect(within(question).getByText(NOTICE)).toBeInTheDocument()

    const cards = screen.getAllByRole('group').filter((one) => one.dataset.slot === 'kpi-card')
    expect(cards.map((card) => within(card).getByRole('heading').textContent)).toEqual([
      'First meetings booked',
      'Calls made',
      'Call to meeting rate',
      'Waiting for a follow-up',
    ])
    const [first, , rate, waiting] = cards
    expect(first).toHaveTextContent('Target 8: 4 a rep a month, 2 reps')
    expect(first).toHaveTextContent('Up 1 on the 30 days before')
    expect(first).toHaveTextContent('First meetings with new leads, last 30 days.')
    expect(within(first).getByText('Behind')).toBeInTheDocument()
    expect(rate).toHaveTextContent('38%')
    expect(waiting).toHaveTextContent('Target: none')
    expect(within(waiting).getByText('Needs you')).toBeInTheDocument()
    expect(FIRST_MEETINGS.headline).toBe(true)
  })

  it('marks the funnel’s biggest drop, and shows each rep’s first meetings against a target', async () => {
    renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    const funnel = screen.getByRole('region', { name: 'Where new leads stall, last 30 days' })
    expect(within(funnel).getByText('Biggest drop')).toBeInTheDocument()
    expect(
      within(funnel).getByRole('button', {
        name: 'Called: 8 leads. 38% went on, 5 stopped here. Biggest drop.',
      }),
    ).toBeInTheDocument()
    const reps = screen.getByRole('region', { name: 'First meetings by rep, last 30 days' })
    expect(within(reps).getByRole('list', { name: 'Key' })).toHaveTextContent(
      'Target 4 a rep a month',
    )
    expect(within(reps).getByText('Jo Sample')).toBeInTheDocument()
  })

  it('groups Do next by why each row is there, and says nothing is sent on its own', async () => {
    renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(
      within(list).getByText(
        'Drafts go to the Assistant for you to check. Nothing is sent on its own.',
      ),
    ).toBeInTheDocument()
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((one) => one.textContent),
    ).toEqual([
      'Pre-reads to draft, 1',
      'Waiting for a follow-up, 1',
      'Met, no deal yet, 1',
      'Not called yet, 1',
    ])
  })

  it('lists who stopped at a step on a click, with Draft all on the biggest drop, and lets it go', async () => {
    const { user } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    const funnel = screen.getByRole('region', { name: 'Where new leads stall, last 30 days' })
    const called = within(funnel).getByRole('button', { name: /^Called: 8 leads/ })
    await user.click(called)
    expect(called).toHaveAttribute('aria-pressed', 'true')
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Called, no meeting yet, 28',
    )
    expect(within(list).getByText('The 3 most urgent of 28.')).toBeInTheDocument()
    expect(
      [...list.querySelectorAll<HTMLElement>('[data-item]')].map((item) => item.dataset.item),
    ).toEqual(['follow_up:302', 'follow_up:306', 'follow_up:307'])
    // The page's one Navy button.
    expect(
      within(list).getByRole('button', { name: 'Draft all 3, Called, no meeting yet' }),
    ).toHaveAttribute('data-variant', 'default')
    expect(screen.getByText('28 leads stopped at Called.')).toBeInTheDocument()

    // Again, or Show all, lets it go.
    await user.click(within(funnel).getByRole('button', { name: 'Show all' }))
    expect(called).toHaveAttribute('aria-pressed', 'false')
    expect(within(list).getAllByRole('heading', { level: 3 })).toHaveLength(4)
  })

  it('picks a step with Enter, and lets it go with Space, from the keyboard alone', async () => {
    const { user } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    const step = screen.getByRole('button', { name: /^Meeting booked: 3 leads/ })
    step.focus()
    await user.keyboard('{Enter}')
    expect(step).toHaveAttribute('aria-pressed', 'true')
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Meeting booked, no pre-read yet, 1',
    )
    // Not the biggest drop: no Draft all.
    expect(within(list).queryByRole('button', { name: /^Draft all/ })).toBeNull()
    await user.keyboard(' ')
    expect(step).toHaveAttribute('aria-pressed', 'false')
  })

  it('lights your own bar, and lists a rep’s first meetings on a click, no deal yet first', async () => {
    const { user } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    const reps = screen.getByRole('region', { name: 'First meetings by rep, last 30 days' })
    expect(
      within(within(reps).getByRole('list', { name: 'Key' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['You', 'Everyone else', 'Target 4 a rep a month'])
    const jo = within(reps).getByRole('button', { name: /^Jo Sample: 2\..* You\.$/ })
    await user.click(jo)
    expect(jo).toHaveAttribute('aria-pressed', 'true')
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent(
      "Jo Sample's first meetings, 2",
    )
    expect(
      [...list.querySelectorAll<HTMLElement>('[data-item]')].map((item) => item.dataset.item),
    ).toEqual(['open_deal:303', 'met:308'])
    // A meeting with a deal opened since has nothing to do.
    const met = list.querySelector<HTMLElement>('[data-item="met:308"]')
    expect(met).toHaveTextContent('Met 9 days ago. Deal opened 2 days ago.')
    // One rep's list: whose each row is goes without saying.
    expect(met).not.toHaveTextContent('Jo Sample')
    expect(within(met as HTMLElement).queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByText('2 first meetings for Jo Sample.')).toBeInTheDocument()

    // A step picked lets the bar go: one list at a time.
    await user.click(screen.getByRole('button', { name: /^Called: 8 leads/ }))
    expect(jo).toHaveAttribute('aria-pressed', 'false')
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Called, no meeting yet, 28',
    )
  })

  it('lists a week’s first meetings on Just me, and says so when there were none', async () => {
    const { user } = renderAt('/reporting/bd?scope=me', { list: listOf([BD_MODULE]) })
    await bdShown()
    const weeks = await screen.findByRole('region', { name: 'My first meetings, week by week' })
    await user.click(within(weeks).getByRole('button', { name: /^3 Dec: 1\./ }))
    const list = screen.getByRole('region', { name: 'Do next' })
    expect(within(list).getByRole('heading', { level: 3 })).toHaveTextContent(
      'First meetings in the week to 3 Dec, 1',
    )
    await user.click(within(weeks).getByRole('button', { name: /^15 Oct: 0\./ }))
    expect(within(list).getByText('No first meetings that week.')).toHaveClass('font-serif')
    await user.click(within(weeks).getByRole('button', { name: 'Show all' }))
    expect(within(list).getAllByRole('heading', { level: 3 })).toHaveLength(4)
  })

  it('says who stopped at the last step is nobody: those leads have a deal', async () => {
    const { user } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    await user.click(screen.getByRole('button', { name: /^Deal opened: 1 lead/ }))
    expect(screen.getByText('This is the last step: these leads have a deal.')).toBeInTheDocument()
  })
})

describe('each button of a row', () => {
  it('Call now opens call prep, and Open a deal opens the company in HubSpot in a new tab', async () => {
    renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    expect(screen.getByRole('link', { name: 'Call now, Sample Freight' })).toHaveAttribute(
      'href',
      '/companies/305?prep=1',
    )
    const deal = screen.getByRole('link', {
      name: 'Open a deal, Harbour Sample Co, opens in a new tab',
    })
    expect(deal).toHaveAttribute('href', 'https://app.hubspot.com/contacts/12345/company/303')
    expect(deal).toHaveAttribute('target', '_blank')
    expect(deal).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    // The company's name opens its own page.
    expect(screen.getByRole('link', { name: 'Sample Freight' })).toHaveAttribute(
      'href',
      '/companies/305',
    )
  })

  it('Draft the pre-read starts it for the meeting, then opens its page to check', async () => {
    const { user, router, server } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    await user.click(screen.getByRole('button', { name: 'Draft the pre-read, Bluegum Sample' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/assistant/meetings/form-m-801')
    })
    expect(asked(server, 'POST', '/companies/meetings/forms').map((one) => one.body)).toEqual([
      { meeting_id: PRE_READ_ROW.meeting_id, where: 'unknown' },
    ])
  })

  it('Draft a follow-up opens the Assistant’s task card, drafted, and sends nothing', async () => {
    const { user, server } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    await user.click(
      screen.getByRole('button', { name: 'Draft a follow-up, Sample Logistics Pty Ltd' }),
    )
    const request = openDraft()
    expect(request?.kind).toBe('draft')
    if (request?.kind !== 'draft' || request.draft.action !== 'task') throw new Error('no task')
    expect(request.draft).toMatchObject({
      subject: 'Follow up with Sample Logistics Pty Ltd',
      kind: 'call',
      body: 'Called 9 days ago. No meeting since.',
      company: { found: { key: '302', name: 'Sample Logistics Pty Ltd' } },
    })
    expect(server.sent.filter((one) => one.method !== 'GET')).toEqual([])
  })

  it('Set a reminder opens the task card with the server’s reminder', async () => {
    const { user } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    await user.click(screen.getByRole('button', { name: 'Set a reminder, Sample Freight' }))
    const request = openDraft()
    if (request?.kind !== 'draft' || request.draft.action !== 'task') throw new Error('no task')
    expect(request.draft).toMatchObject({ subject: 'Call Sample Freight', kind: 'call' })
    expect(request.draft.company.found?.key).toBe('305')
  })

  it('Draft all opens each follow-up in turn, after each send, and stops when one is closed', async () => {
    const { user } = renderAt('/reporting/bd', { list: listOf([BD_MODULE]) })
    await bdShown()
    await user.click(screen.getByRole('button', { name: /^Called: 8 leads/ }))
    await user.click(screen.getByRole('button', { name: 'Draft all 3, Called, no meeting yet' }))
    expect(
      await screen.findByText('3 follow-ups to check, one card at a time. Close a card to stop.'),
    ).toBeInTheDocument()
    const name = () => {
      const request = openDraft()
      return request?.kind === 'draft' && request.draft.action === 'task'
        ? request.draft.company.found?.name
        : null
    }
    expect(name()).toBe('Sample Logistics Pty Ltd')
    // The rep sends it: its hold starts and the card closes. The next one opens.
    act(() => {
      const request = openDraft()
      if (request?.kind !== 'draft') throw new Error('no draft')
      keepCardDraft(request.draft, true)
      closeCard()
    })
    await waitFor(() => {
      expect(name()).toBe('Northwind')
    })
    // The rep closes this one: the turns stop, and the page says where.
    act(() => {
      const request = openDraft()
      if (request?.kind !== 'draft') throw new Error('no draft')
      keepCardDraft(request.draft)
      closeCard()
    })
    expect(
      await screen.findByText('Stopped at follow-up 2 of 3. The rest are still on the list.'),
    ).toBeInTheDocument()
    expect(openDraft()).toBeNull()
  })

  it('Draft all starts the pre-reads not drafted yet, then points to Meetings', async () => {
    const withForm = {
      ...PRE_READ_ROW,
      key: 'pre_read:308',
      form_id: 'f-308',
      company: { ...PRE_READ_ROW.company, hubspot_id: '308', name: 'Sample Harbour' },
    }
    const funnel = {
      ...FUNNEL,
      biggest_drop: 'meeting' as const,
      draft_all: { action: 'draft_pre_read' as const, label: 'Draft all 2', count: 2 },
      steps: FUNNEL.steps.map((step) =>
        step.key === 'meeting'
          ? { ...step, biggest_drop: true, rows: [PRE_READ_ROW, withForm], rows_total: 2 }
          : { ...step, biggest_drop: false },
      ),
    }
    const { user, server } = renderAt('/reporting/bd', {
      list: listOf([BD_MODULE]),
      modules: { bd: { ...BD, charts: [funnel] } },
    })
    await bdShown()
    await user.click(screen.getByRole('button', { name: /^Meeting booked: 3 leads/ }))
    const draftAll = screen.getByRole('button', {
      name: 'Draft all 2, Meeting booked, no pre-read yet',
    })
    // Before the click, it says AI drafts them, as Meetings' "Draft it" does.
    expect(draftAll).toHaveAccessibleDescription(
      "AI drafts each pre-read. You check each one on Meetings before it's sent.",
    )
    await user.click(draftAll)
    expect(
      await screen.findByText(
        'AI is drafting 1 pre-read, and 1 draft is ready already. Check each one on Meetings, then send it.',
      ),
    ).toBeInTheDocument()
    // Only the one not drafted yet is started; the other is already on Meetings.
    expect(asked(server, 'POST', '/companies/meetings/forms').map((one) => one.body)).toEqual([
      { meeting_id: 'm-801', where: 'unknown' },
    ])
    expect(screen.getByRole('button', { name: 'Open Meetings' })).toBeInTheDocument()
  })

  it('leaves out what this person can’t open: call prep without Companies, HubSpot without a user', async () => {
    renderAt('/reporting/bd', {
      me: meAs('staff', ['dashboards.bd', 'companies.call_prep'], 'none'),
      list: listOf([BD_MODULE]),
    })
    await bdShown()
    expect(screen.queryByRole('link', { name: /^Call now/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /^Open a deal/ })).toBeNull()
    // No Companies tick: the company's name is plain text.
    expect(screen.queryByRole('link', { name: 'Sample Freight' })).toBeNull()
    expect(screen.getByText('Sample Freight')).toBeInTheDocument()
  })
})
