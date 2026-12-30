/**
 * The Run tick's pop-ups on Key projects (PLAN-V38 T2-3, choices 6, 8 and 9): Set up Key projects
 * on the first visit (the suggested list, ticked, with each deal's group), Add to Key projects
 * (a search, then Add, several in a row, each with Undo: PLAN-V40 T6-1, choice 38), and Meeting
 * settings (saved all at once). Each opens and closes by keyboard, and gives the focus back.
 * Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Feature } from '@/auth/can'
import type { Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { strategyPerson as person } from '../now-fixtures'
import {
  ALEX,
  emptyList,
  KIM,
  keyProjects,
  manySuggestedDeals,
  meetingSettings,
  PAT,
} from './fixtures'
import KeyProjectsPage from './index'
import { API, changes, LIST_PATH, problem, serveProjects, type ServeOptions } from './test-server'

const RUN: Feature = 'strategy_meeting.run'
const SET_UP = `${LIST_PATH}/set-up`
const DEALS = `${LIST_PATH}/deals`
const SETTINGS = `${API}/settings`

interface ShowOptions extends ServeOptions {
  signIn?: SignIn
  width?: number
}

function show({ signIn = person('staff', [RUN]), width = 1440, ...options }: ShowOptions = {}) {
  asWidth(width)
  const server = serveProjects(signIn, options)
  const view = renderWithProviders(<KeyProjectsPage />, {
    queryClient: server.queryClient,
    route: '/strategy-meeting',
  })
  return { ...view, calls: server.calls }
}

/** Tab, and only Tab, until `target` has the focus. */
async function tabTo(user: UserEvent, target: HTMLElement, most = 120): Promise<void> {
  for (let step = 0; step < most && document.activeElement !== target; step += 1) {
    await user.tab()
  }
  expect(document.activeElement).toBe(target)
}

/** A deal's tick box in Set up, by its company. */
function tickOf(dialog: HTMLElement, company: string): HTMLElement {
  return within(dialog).getByRole('checkbox', { name: new RegExp(`^${company}`) })
}

afterEach(() => {
  toast.dismiss()
})

describe('Set up Key projects', () => {
  it("offers the first visit's suggested list, ticked, with each deal's group, and adds the ticked ones", async () => {
    const { user, calls } = show({ list: emptyList() })
    await user.click(await screen.findByRole('button', { name: 'Set up Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
    await within(dialog).findByRole('list', { name: 'Suggested deals' })
    expect(dialog).toHaveAccessibleDescription(
      /^Open deals of A\$2M or more, the biggest first\. Untick any/,
    )

    expect(tickOf(dialog, 'Northwind Traders')).toBeChecked()
    expect(tickOf(dialog, 'Sample Insurance')).toBeChecked()
    expect(tickOf(dialog, 'Contoso Media')).toBeChecked()
    // Taken off before: it starts unticked, and says when.
    expect(tickOf(dialog, 'Acme Foods')).not.toBeChecked()
    expect(tickOf(dialog, 'Acme Foods')).toHaveAccessibleDescription('Taken off 3 Nov')
    expect(tickOf(dialog, 'Northwind Traders')).toHaveAccessibleDescription(
      /^Proposal · Jo Sample · Contract by 31 Mar/,
    )
    // Each deal's group, by its pipeline.
    const contoso = within(dialog).getByRole('radiogroup', { name: 'Group: Contoso Media' })
    expect(within(contoso).getByRole('radio', { name: 'CR' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(
      within(dialog).getByText(
        'More deals qualify than this list shows. Add the rest one by one with Add to Key projects.',
      ),
    ).toBeInTheDocument()

    await user.click(within(contoso).getByRole('radio', { name: 'BD' }))
    await user.click(tickOf(dialog, 'Sample Insurance'))
    await user.click(within(dialog).getByRole('button', { name: 'Add 2 to Key projects' }))

    await waitFor(() => {
      expect(changes(calls)).toEqual([
        expect.objectContaining({
          method: 'POST',
          path: SET_UP,
          body: {
            deals: [
              { hubspot_deal_id: '9101', group: 'bd', focus: false },
              { hubspot_deal_id: '9103', group: 'bd', focus: false },
            ],
          },
        }),
      ])
    })
    expect(await screen.findByText('Added 3 to Key projects.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Set up Key projects' })).toBeNull()
    })
  })

  it('asks for at least one deal, and sends nothing', async () => {
    const { user, calls } = show({ list: emptyList() })
    await user.click(await screen.findByRole('button', { name: 'Set up Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
    await within(dialog).findByRole('list', { name: 'Suggested deals' })
    for (const company of ['Northwind Traders', 'Sample Insurance', 'Contoso Media']) {
      await user.click(tickOf(dialog, company))
    }
    await user.click(within(dialog).getByRole('button', { name: 'Add 0 to Key projects' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Pick at least one deal.')
    expect(changes(calls)).toEqual([])
  })

  it("says why the deals weren't added, in the server's words", async () => {
    const { user } = show({
      list: emptyList(),
      more: {
        [SET_UP]: () =>
          problem(
            409,
            'list_full',
            'Key projects is full',
            'Take a project off the list before you add more.',
          ),
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Set up Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
    await within(dialog).findByRole('list', { name: 'Suggested deals' })
    await user.click(within(dialog).getByRole('button', { name: 'Add 3 to Key projects' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Key projects is full. Take a project off the list before you add more.',
    )
  })

  it('says when no open deal is big enough, and offers Add instead', async () => {
    const { user } = show({
      list: emptyList(),
      more: {
        [`${LIST_PATH}/suggested`]: { min_value_cents: 200_000_000, more: false, deals: [] },
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Set up Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
    expect(
      await within(dialog).findByText('No open deal of A$2M or more is waiting to go on the list.'),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add to Key projects' }))
    expect(await screen.findByRole('dialog', { name: 'Add to Key projects' })).toBeInTheDocument()
  })
})

// Al-khair, 20 Dec 2026: "I don't want a long list". A long list comes in value bands, the first
// open, and the buttons stay at the foot with how many are ticked and their value.
describe('Set up Key projects, a long list', () => {
  const SUGGESTED = `${LIST_PATH}/suggested`

  async function openLong(width = 1440) {
    const view = show({ width, list: emptyList(), more: { [SUGGESTED]: manySuggestedDeals() } })
    await view.user.click(await screen.findByRole('button', { name: 'Set up Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
    await within(dialog).findByRole('list', { name: 'Suggested deals' })
    return { ...view, dialog }
  }

  function bandOf(dialog: HTMLElement, label: string): HTMLElement {
    return within(dialog).getByRole('button', {
      name: new RegExp(`^${label.replaceAll('$', '\\$')}:`),
    })
  }

  it('comes in value bands, the biggest open and the rest folded, each with its count, value and ticks', async () => {
    const { user, dialog } = await openLong()
    const top = bandOf(dialog, 'A$10M or more')
    const middle = bandOf(dialog, 'A$5M to A$10M')
    const rest = bandOf(dialog, 'A$2M to A$5M')
    expect(top).toHaveAccessibleName('A$10M or more: 2 deals · A$30M, 2 of 2 ticked')
    expect(middle).toHaveAccessibleName('A$5M to A$10M: 4 deals · A$27M, 4 of 4 ticked')
    expect(rest).toHaveAccessibleName('A$2M to A$5M: 6 deals · A$18.2M, 5 of 6 ticked')
    expect(top).toHaveAttribute('aria-expanded', 'true')
    expect(middle).toHaveAttribute('aria-expanded', 'false')
    expect(rest).toHaveAttribute('aria-expanded', 'false')

    // The open band's deals, each in two lines, the company not said twice.
    expect(tickOf(dialog, 'Fabrikam Health')).toHaveAccessibleName(
      /^Fabrikam Health · New head office/,
    )
    expect(tickOf(dialog, 'Tailspin Toys')).toBeChecked()
    expect(within(dialog).queryByRole('checkbox', { name: /^Woodgrove Bank/ })).toBeNull()
    // A band's own tick: a dash while only some of its deals are ticked.
    expect(
      within(dialog).getByRole('checkbox', { name: 'Every deal of A$10M or more' }),
    ).toBeChecked()
    expect(
      within(dialog).getByRole('checkbox', { name: 'Every deal of A$2M to A$5M' }),
    ).toBePartiallyChecked()
    // The foot: how many are ticked, and their value.
    expect(within(dialog).getByText('11 of 12 deals ticked · A$73M')).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: 'Add 11 to Key projects' }),
    ).toBeInTheDocument()

    await user.click(rest)
    expect(rest).toHaveAttribute('aria-expanded', 'true')
    expect(tickOf(dialog, 'Acme Foods')).not.toBeChecked()
    expect(tickOf(dialog, 'Acme Foods')).toHaveAccessibleDescription('Taken off 3 Nov')
    expect(tickOf(dialog, 'Alpine Ski House')).toHaveAccessibleName(/^Alpine Ski House · Alpine/)
    expect(
      within(within(dialog).getByRole('list', { name: 'A$2M to A$5M' })).getAllByRole('checkbox'),
    ).toHaveLength(6)
    await user.click(top)
    expect(within(dialog).queryByRole('checkbox', { name: /^Fabrikam Health/ })).toBeNull()
  })

  it("ticks or unticks a whole band with its own tick, folded or not, and adds what's ticked", async () => {
    const { user, dialog, calls } = await openLong()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Every deal of A$10M or more' }))
    expect(tickOf(dialog, 'Fabrikam Health')).not.toBeChecked()
    expect(tickOf(dialog, 'Tailspin Toys')).not.toBeChecked()
    expect(within(dialog).getByText('9 of 12 deals ticked · A$43M')).toBeInTheDocument()

    // Folded, its tick works the same, and it stays folded.
    const rest = bandOf(dialog, 'A$2M to A$5M')
    const restTick = within(dialog).getByRole('checkbox', { name: 'Every deal of A$2M to A$5M' })
    await user.click(restTick)
    expect(restTick).toBeChecked()
    expect(rest).toHaveAttribute('aria-expanded', 'false')
    expect(rest).toHaveAccessibleName(/6 of 6 ticked$/)
    expect(within(dialog).getByText('10 of 12 deals ticked · A$45.2M')).toBeInTheDocument()
    await user.click(restTick)
    expect(restTick).not.toBeChecked()
    expect(within(dialog).getByText('4 of 12 deals ticked · A$27M')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Add 4 to Key projects' }))
    await waitFor(() => {
      expect(changes(calls)).toEqual([
        expect.objectContaining({
          method: 'POST',
          path: SET_UP,
          body: {
            deals: [
              { hubspot_deal_id: '9203', group: 'bd', focus: false },
              { hubspot_deal_id: '9204', group: 'bd', focus: false },
              { hubspot_deal_id: '9205', group: 'cr', focus: false },
              { hubspot_deal_id: '9206', group: 'bd', focus: false },
            ],
          },
        }),
      ])
    })
  })

  it('keeps a short list as one plain list, with the same foot', async () => {
    const { user } = show({ list: emptyList() })
    await user.click(await screen.findByRole('button', { name: 'Set up Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
    await within(dialog).findByRole('list', { name: 'Suggested deals' })
    expect(within(dialog).queryByRole('checkbox', { name: /^Every deal of/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { expanded: false })).toBeNull()
    expect(within(dialog).getByText('3 of 4 deals ticked · A$9.2M')).toBeInTheDocument()
  })

  it('works the same in the sheet on a phone', async () => {
    const { user, dialog, calls } = await openLong(390)
    expect(dialog).toHaveAttribute('data-slot', 'bottom-sheet')
    const middle = bandOf(dialog, 'A$5M to A$10M')
    await user.click(middle)
    expect(tickOf(dialog, 'Coho Winery')).toBeChecked()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Every deal of A$10M or more' }))
    expect(within(dialog).getByText('9 of 12 deals ticked · A$43M')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add 9 to Key projects' }))
    await waitFor(() => {
      expect(changes(calls)).toHaveLength(1)
    })
  })
})

describe('Add to Key projects', () => {
  it('searches the open deals, adds one with its group, and says when one is on the list already', async () => {
    const list = keyProjects()
    const { user, calls } = show({
      list,
      more: {
        [LIST_PATH]: (call: Call) => {
          if (call.method === 'GET') return Response.json(list)
          const body = call.body as { hubspot_deal_id: string }
          return body.hubspot_deal_id === '9102'
            ? problem(409, 'already_on_list', 'That deal is on the list already', '')
            : Response.json(
                {
                  id: 'b0000000-0000-4000-8000-000000000999',
                  hubspot_deal_id: body.hubspot_deal_id,
                  deal_name: 'Head office over two levels',
                  company_name: 'Northwind Traders',
                  group: 'cr',
                  focus: false,
                  rating: null,
                  strategy_on: null,
                  on_list: true,
                  version: 1,
                },
                { status: 201 },
              )
        },
      },
    })
    const toolbar = await screen.findByRole('region', { name: 'Key projects by group' })
    await user.click(within(toolbar).getByRole('button', { name: 'Add to Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add to Key projects' })
    const search = within(dialog).getByRole('searchbox', { name: 'Search open deals' })
    await waitFor(() => {
      expect(search).toHaveFocus()
    })

    await user.type(search, 'north')
    await waitFor(() => {
      expect(calls.some((call) => call.path === DEALS && call.search === '?q=north')).toBe(true)
    })
    const results = await within(dialog).findByRole('list', { name: 'Search open deals' })
    const northwind = within(results).getAllByRole('listitem')[0]
    await user.click(
      within(
        within(northwind).getByRole('radiogroup', { name: 'Group: Northwind Traders' }),
      ).getByRole('radio', { name: 'CR' }),
    )
    await user.click(within(northwind).getByRole('button', { name: 'Add' }))
    await waitFor(() => {
      expect(within(northwind).getByRole('status')).toHaveTextContent('Added')
    })
    expect(changes(calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: LIST_PATH,
        body: { hubspot_deal_id: '9101', group: 'cr', focus: false },
      }),
    ])
    expect(await screen.findByText('Northwind Traders is on Key projects.')).toBeInTheDocument()

    // It stays open: the next one.
    const insurance = within(results).getAllByRole('listitem')[1]
    await user.click(within(insurance).getByRole('button', { name: 'Add' }))
    await waitFor(() => {
      expect(within(insurance).getByRole('status')).toHaveTextContent('On the list already')
    })
    expect(screen.getByRole('dialog', { name: 'Add to Key projects' })).toBeInTheDocument()
  })
})

// PLAN-V40 T6-1 "Done when": an add's message with Undo, which takes that deal off.
describe("an add's Undo", () => {
  /** The project the fake server's add makes. */
  const ADDED = 'b0000000-0000-4000-8000-000000000999'
  const ADDED_PATH = `${LIST_PATH}/${ADDED}`

  /** A server that takes the added deal off again, or refuses to. */
  function undoServer(refuse = false): ServeOptions {
    return {
      more: {
        [ADDED_PATH]: () =>
          refuse
            ? problem(409, 'project_changed', 'Someone changed this project', 'Open it again.')
            : Response.json({
                id: ADDED,
                hubspot_deal_id: '9301',
                deal_name: 'Two floors',
                company_name: 'Sample Health',
                group: 'bd',
                focus: false,
                rating: null,
                strategy_on: null,
                on_list: false,
                version: 2,
              }),
      },
    }
  }

  /** Add opened, and its first deal added. Gives its row and the message's Undo. */
  async function addFirst(user: UserEvent) {
    const toolbar = await screen.findByRole('region', { name: 'Key projects by group' })
    await user.click(within(toolbar).getByRole('button', { name: 'Add to Key projects' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add to Key projects' })
    const results = await within(dialog).findByRole('list', { name: 'Search open deals' })
    const row = within(results).getAllByRole('listitem')[0]
    await user.click(within(row).getByRole('button', { name: 'Add' }))
    const line = await screen.findByText('Northwind Traders is on Key projects.')
    const message = line.closest('[data-sonner-toast]') as HTMLElement
    return { dialog, row, message }
  }

  it("has Undo on the add's message, which takes that deal off again, once", async () => {
    const { user, calls } = show(undoServer())
    const { dialog, row, message } = await addFirst(user)
    expect(within(row).getByRole('status')).toHaveTextContent('Added')

    await user.click(within(message).getByRole('button', { name: 'Undo' }))

    await waitFor(() => {
      expect(changes(calls).at(-1)).toEqual(
        // The version the add gave back.
        expect.objectContaining({ method: 'DELETE', path: ADDED_PATH, search: '?version=1' }),
      )
    })
    // The row offers Add again, and the message says where the deal is now.
    expect(await within(row).findByRole('button', { name: 'Add' })).toBeInTheDocument()
    expect(within(row).queryByRole('status')).toBeNull()
    expect(await screen.findByText('Northwind Traders is off the list.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Northwind Traders is on Key projects.')).toBeNull()
    })
    // It stays open, for the next one.
    expect(dialog).toBeInTheDocument()
    expect(changes(calls).filter((call) => call.method === 'DELETE')).toHaveLength(1)
  })

  it("has the same Undo on the deal's row, by keyboard, and the two act once between them", async () => {
    const { user, calls } = show(undoServer())
    const { row, message } = await addFirst(user)
    const undo = within(row).getByRole('button', {
      name: 'Undo: take Northwind Traders off the list again',
    })
    // The focus went on from Add to Undo: Add went as it was pressed.
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })

    await user.keyboard('{Enter}')

    const add = await within(row).findByRole('button', { name: 'Add' })
    await waitFor(() => {
      expect(add).toHaveFocus()
    })
    await waitFor(() => {
      expect(changes(calls).filter((call) => call.method === 'DELETE')).toHaveLength(1)
    })
    // The message's Undo went with it: one take off in all.
    await waitFor(() => {
      expect(message).not.toBeInTheDocument()
    })
    expect(changes(calls).filter((call) => call.method === 'DELETE')).toHaveLength(1)
  })

  it('says why in plain words when the deal could not be taken off, and keeps "Added"', async () => {
    const { user } = show(undoServer(true))
    const { row, message } = await addFirst(user)

    await user.click(within(message).getByRole('button', { name: 'Undo' }))

    expect(
      await screen.findByText('Someone changed this project', { exact: false }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(within(row).getByRole('status')).toHaveTextContent('Added')
    })
    // Its Undo is back, to try again.
    expect(
      within(row).getByRole('button', { name: 'Undo: take Northwind Traders off the list again' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Northwind Traders is off the list.')).toBeNull()
  })
})

describe('Meeting settings', () => {
  it('saves the day, the time, how often, the reminder and who gets the minutes, all at once', async () => {
    const { user, calls } = show()
    await user.click(await screen.findByRole('button', { name: 'Meeting settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Meeting settings' })
    expect(dialog).toHaveAccessibleDescription('Only the person who runs the meeting sees these.')
    const form = await within(dialog).findByRole('form', { name: 'Meeting settings' })
    expect(within(form).getByRole('combobox', { name: 'Day' })).toHaveTextContent('Tuesday')
    expect(within(form).getByRole('combobox', { name: 'Time' })).toHaveTextContent('9:00 am')
    expect(
      within(form).getByRole('switch', { name: 'Remind everyone the day before' }),
    ).toBeChecked()
    expect(form).toHaveTextContent("The status update is saved to HubSpot's Sales Meeting Notes.")

    await user.click(within(form).getByRole('combobox', { name: 'Day' }))
    await user.click(await screen.findByRole('option', { name: 'Thursday' }))
    await user.click(within(form).getByRole('combobox', { name: 'Time' }))
    await user.click(await screen.findByRole('option', { name: '10:30 am' }))
    await user.click(within(form).getByRole('radio', { name: 'Every two weeks' }))
    const next = within(form).getByRole('radiogroup', { name: 'Next meeting' })
    expect(
      within(next)
        .getAllByRole('radio')
        .map((one) => one.textContent),
    ).toEqual(['Thu 24 Dec', 'Thu 31 Dec'])
    await user.click(within(next).getByRole('radio', { name: 'Thu 31 Dec' }))
    await user.click(within(form).getByRole('switch', { name: 'Remind everyone the day before' }))
    await user.click(within(form).getByRole('button', { name: `Take ${KIM.name} off the minutes` }))
    expect(within(form).getByText('Nobody else yet.')).toBeInTheDocument()
    await user.click(within(form).getByRole('combobox', { name: 'Add a person' }))
    await user.click(await screen.findByRole('option', { name: ALEX.name }))
    await user.click(within(form).getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(changes(calls)).toEqual([
        expect.objectContaining({
          method: 'PUT',
          path: SETTINGS,
          body: {
            day: 'thursday',
            time: '10:30',
            every: 'every_two_weeks',
            first_meeting_on: '2026-12-31',
            remind: false,
            minutes_to: [ALEX.account_id],
          },
        }),
      ])
    })
    expect(await screen.findByText('Meeting settings saved')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Meeting settings' })).toBeNull()
    })
  })

  it('offers the whole team for the minutes, not only the people on the key projects', async () => {
    const { user, calls } = show()
    await user.click(await screen.findByRole('button', { name: 'Meeting settings' }))
    const form = await within(
      await screen.findByRole('dialog', { name: 'Meeting settings' }),
    ).findByRole('form', { name: 'Meeting settings' })
    expect(calls.some((call) => call.path === `${SETTINGS}/people`)).toBe(true)
    await user.click(within(form).getByRole('combobox', { name: 'Add a person' }))
    // Kim gets them already; Pat is on no key project, and the team's list offers them too.
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'Alex Sample',
      'Jo Sample',
      PAT.name,
      'Sam Sample',
    ])
    await user.click(screen.getByRole('option', { name: PAT.name }))
    expect(
      within(form).getByRole('button', { name: `Take ${PAT.name} off the minutes` }),
    ).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Save settings' }))
    await waitFor(() => {
      expect(changes(calls)).toEqual([
        expect.objectContaining({
          method: 'PUT',
          path: SETTINGS,
          body: expect.objectContaining({ minutes_to: [KIM.account_id, PAT.id] }) as unknown,
        }),
      ])
    })
  })

  it('offers the people on the key projects when the team’s list can’t be read', async () => {
    const { user } = show({
      more: {
        [`${SETTINGS}/people`]: () =>
          problem(403, 'feature_not_allowed', "You don't have access", 'Ask the Platform admin.'),
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Meeting settings' }))
    const form = await within(
      await screen.findByRole('dialog', { name: 'Meeting settings' }),
    ).findByRole('form', { name: 'Meeting settings' })
    await user.click(within(form).getByRole('combobox', { name: 'Add a person' }))
    const offered = (await screen.findAllByRole('option')).map((option) => option.textContent)
    expect(offered).toContain(ALEX.name)
    expect(offered).not.toContain(PAT.name)
  })

  it("says why the settings weren't saved, and keeps what was picked", async () => {
    const { user } = show({
      more: {
        [SETTINGS]: (call: Call) =>
          call.method === 'GET'
            ? Response.json(meetingSettings())
            : problem(
                422,
                'meeting_settings_invalid',
                "Those settings can't be saved",
                'Pick a time between 7:00 am and 6:00 pm.',
              ),
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Meeting settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Meeting settings' })
    const form = await within(dialog).findByRole('form', { name: 'Meeting settings' })
    await user.click(within(form).getByRole('switch', { name: 'Remind everyone the day before' }))
    await user.click(within(form).getByRole('button', { name: 'Save settings' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      "Those settings can't be saved. Pick a time between 7:00 am and 6:00 pm.",
    )
    expect(
      within(form).getByRole('switch', { name: 'Remind everyone the day before' }),
    ).not.toBeChecked()
  })
})

describe('by keyboard alone', () => {
  it.each([390, 1440])(
    'opens Meeting settings and Set up, and gives the focus back as each closes, at %ipx',
    async (width) => {
      const { user, unmount } = show({ width })
      const settings = await screen.findByRole('button', { name: 'Meeting settings' })
      await tabTo(user, settings)
      await user.keyboard('{Enter}')
      const dialog = await screen.findByRole('dialog', { name: 'Meeting settings' })
      await within(dialog).findByRole('form', { name: 'Meeting settings' })
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Meeting settings' })).toBeNull()
      })
      await waitFor(() => {
        expect(settings).toHaveFocus()
      })
      unmount()

      const first = show({ width, list: emptyList() })
      const setUp = await screen.findByRole('button', { name: 'Set up Key projects' })
      await tabTo(first.user, setUp)
      await first.user.keyboard('{Enter}')
      const setUpDialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
      await within(setUpDialog).findByRole('list', { name: 'Suggested deals' })
      // Space ticks and unticks a deal.
      const northwind = tickOf(setUpDialog, 'Northwind Traders')
      await tabTo(first.user, northwind)
      await first.user.keyboard(' ')
      expect(northwind).not.toBeChecked()
      await first.user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Set up Key projects' })).toBeNull()
      })
      await waitFor(() => {
        expect(setUp).toHaveFocus()
      })
    },
    // Many key presses: slow on a busy computer.
    30_000,
  )

  // PLAN-V38's review: the button that opened Add went with Set up, and Set up's own goes once
  // the list has projects. The focus never drops to the top of the page.
  it.each([390, 1440])(
    'gives the focus back to Set up after "Add instead" closes, at %ipx',
    async (width) => {
      const { user } = show({
        width,
        list: emptyList(),
        more: {
          [`${LIST_PATH}/suggested`]: { min_value_cents: 200_000_000, more: false, deals: [] },
        },
      })
      const setUp = await screen.findByRole('button', { name: 'Set up Key projects' })
      await tabTo(user, setUp)
      await user.keyboard('{Enter}')
      const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
      const instead = await within(dialog).findByRole('button', { name: 'Add to Key projects' })
      await tabTo(user, instead)
      await user.keyboard('{Enter}')
      const add = await screen.findByRole('dialog', { name: 'Add to Key projects' })
      await waitFor(() => {
        expect(within(add).getByRole('searchbox', { name: 'Search open deals' })).toHaveFocus()
      })
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      // Its own button went with Set up: the focus goes back to the page's Set up.
      await waitFor(() => {
        expect(setUp).toHaveFocus()
      })
    },
    30_000,
  )

  it.each([390, 1440])(
    'gives the focus to the list once Set up has put its deals on it, at %ipx',
    async (width) => {
      let added = false
      const { user } = show({
        width,
        list: emptyList(),
        more: {
          [LIST_PATH]: (call: Call) =>
            call.method === 'GET' ? Response.json(added ? keyProjects() : emptyList()) : undefined,
          [SET_UP]: () => {
            added = true
            return Response.json({ added: 3, already: 0, not_found: [] })
          },
        },
      })
      const setUp = await screen.findByRole('button', { name: 'Set up Key projects' })
      await tabTo(user, setUp)
      await user.keyboard('{Enter}')
      const dialog = await screen.findByRole('dialog', { name: 'Set up Key projects' })
      await within(dialog).findByRole('list', { name: 'Suggested deals' })
      const send = within(dialog).getByRole('button', { name: /^Add \d+ to Key projects$/ })
      await tabTo(user, send)
      await user.keyboard('{Enter}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      // "Set up Key projects" went with the first visit's page: the list's open tab has it.
      const tab = await screen.findByRole('tab', { name: /^Business development/ })
      await waitFor(() => {
        expect(tab).toHaveFocus()
      })
      expect(setUp).not.toBeInTheDocument()
    },
    30_000,
  )
})
