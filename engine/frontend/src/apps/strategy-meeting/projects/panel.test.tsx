/**
 * A project's panel (PLAN-V38 T2-3, choices 8 and 16): beside the list on a laptop and from the
 * bottom on a phone, its top, its facts, the Status and Win plan tabs and its foot; Edit for the
 * Run tick and for a rep on their own project, never for someone else's or a Viewer's; someone
 * else's change first; "Take it off the list" beside Edit for the Run tick, with Undo, and gone
 * from Edit (PLAN-V40 choice 39); and a project that went off the list. The four tabs, the Actions
 * and Meetings tabs and Previous and Next are in `panel-tabs.test.tsx`. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { StrategyProjects } from '@/api/hooks/strategy-projects'
import type { Feature } from '@/auth/can'
import { dealPageHref } from '@/components/next-step/steps'
import type { Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { STRATEGY_MEETING_PATH, UPDATES_PATH } from '../names'
import { strategyPerson as person } from '../now-fixtures'
import { keyProjects, projectId, projectPanel } from './fixtures'
import KeyProjectsPage from './index'
import { allProjects, findProject } from './model'
import { changes, LIST_PATH, problem, serveProjects, type ServeOptions } from './test-server'

const RUN: Feature = 'strategy_meeting.run'
const JOIN: Feature = 'strategy_meeting.join'
const DEALS: Feature = 'companies.deals'

/** Northwind Traders: Jo's, on Business development this quarter, the first to talk about. */
const NORTHWIND = projectId(1)
/** Sample Legal: Sam's. */
const SAMPLE_LEGAL = projectId(2)
/** Contoso Media: on Client relations, Sam's as its CR rep. */
const CONTOSO_MEDIA = projectId(15)

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

interface ShowOptions extends ServeOptions {
  signIn?: SignIn
  width?: number
  open?: string | null
}

function show({
  signIn = person('staff', [RUN, DEALS]),
  width = 1440,
  open = NORTHWIND,
  ...options
}: ShowOptions = {}) {
  asWidth(width)
  const server = serveProjects(signIn, options)
  const view = renderWithProviders(
    <>
      <Routes>
        <Route path={STRATEGY_MEETING_PATH} element={<KeyProjectsPage />} />
      </Routes>
      <Where />
    </>,
    {
      queryClient: server.queryClient,
      route: open ? `${STRATEGY_MEETING_PATH}?project=${open}` : STRATEGY_MEETING_PATH,
    },
  )
  return { ...view, calls: server.calls, list: server.list }
}

function where(): string {
  return screen.getByTestId('where').textContent
}

/** The panel, once its own read is in: its tabs show. */
async function panel(name: string): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name })
  await within(dialog).findByRole('tab', { name: 'Status' })
  return dialog
}

/** A row's company button on the list. */
function rowButton(id: string): HTMLElement {
  const button = document.querySelector<HTMLElement>(`[data-row-id="${id}"] button`)
  if (!button) throw new Error(`no row ${id}`)
  return button
}

afterEach(() => {
  toast.dismiss()
})

describe('the panel on a laptop', () => {
  it("opens beside the list with the project's top, its facts, Status and its foot", async () => {
    const list = keyProjects()
    const project = findProject(list, NORTHWIND)
    if (!project) throw new Error('no Northwind')
    const { user } = show({
      list,
      panel: () => projectPanel(project, { card: list.cards[0] ?? null }),
    })
    const dialog = await panel('Northwind Traders')
    // Beside the list, 576px from a tablet up.
    expect(dialog).toHaveAttribute('data-side', 'right')
    expect(dialog).toHaveAttribute('data-slot', 'project-panel')
    expect(dialog).toHaveAccessibleDescription('Head office over two levels · Melbourne')
    expect(
      within(dialog).getByText('Business development · To handover/strategy this quarter'),
    ).toBeInTheDocument()

    const first = within(dialog).getByRole('region', { name: 'Talk about it first' })
    expect(first).toHaveTextContent('Strategy date moved 2 times.')
    expect(first).toHaveTextContent('Contour HQ: strategy date was 5 Dec, then 12 Dec, now 29 Dec')
    expect(first).toHaveTextContent('Ask Jo: Has the board signed off the budget?')
    expect(first.querySelector('[data-slot="ai-made"]')).not.toBeNull()

    const facts = dialog.querySelector('dl')
    expect(facts).toHaveAccessibleName("The project's facts")
    expect(facts).toHaveTextContent(/ValueA\$4\.2M/)
    expect(facts).toHaveTextContent('Rating4 of 5')
    expect(facts).toHaveTextContent('Strategy by29 Dec')
    expect(facts).toHaveTextContent(/Contract by12 Mar/)

    const status = within(dialog).getByRole('tabpanel', { name: 'Status' })
    expect(within(status).getByRole('region', { name: 'Status update' })).toHaveTextContent(
      'Waiting on their board to approve the budget, then the brief goes to three builders.Updated 10 Dec',
    )
    expect(
      within(status).getByRole('link', { name: "Check AI's draft in Status updates" }),
    ).toHaveAttribute('href', UPDATES_PATH)
    expect(within(status).getByRole('region', { name: 'Next action' })).toHaveTextContent(
      'Walk through the test fit with their COO',
    )
    expect(
      within(status).getByRole('region', { name: 'Since the last meeting' }),
    ).toHaveTextContent('Strategy date moved from 12 Dec to 29 Dec')
    expect(within(status).getByRole('region', { name: 'About the project' })).toHaveTextContent(
      'BD rep: Jo Sample · CR rep: not yet',
    )
    expect(
      within(status).getByRole('region', { name: 'Where each fact is from' }),
    ).toHaveTextContent("From HubSpot's Amount.")
    const history = within(status).getByRole('region', { name: 'History' })
    expect(history).toHaveTextContent('Rating changed from 3 to 4')
    expect(history).toHaveTextContent('Sam Sample · 16 Dec')
    expect(history).toHaveTextContent('Added with Set up Key projects')

    // No win plan for this project (`win-plan.test.tsx` has the rest): a quiet line, never a gap.
    await user.click(within(dialog).getByRole('tab', { name: 'Win plan' }))
    expect(within(dialog).getByRole('heading', { name: 'No win plan yet.' })).toBeInTheDocument()

    expect(within(dialog).getByRole('link', { name: 'Open the deal page' })).toHaveAttribute(
      'href',
      dealPageHref('9001'),
    )
    const hubspot = within(dialog).getByRole('link', {
      name: 'Open in HubSpot: Northwind Traders (opens in a new tab)',
    })
    expect(hubspot).toHaveAttribute('href', 'https://app.hubspot.com/contacts/1/deal/9001')
    expect(hubspot).toHaveAttribute('target', '_blank')
  })

  it('keeps the list usable: another row swaps the project, and Esc gives the focus back', async () => {
    const { user } = show({ open: null })
    await screen.findByRole('region', { name: 'Key projects by group' })

    await user.click(rowButton(NORTHWIND))
    await panel('Northwind Traders')
    expect(where()).toBe(`/strategy-meeting?project=${NORTHWIND}`)
    expect(document.querySelector(`[data-row-id="${NORTHWIND}"]`)).toHaveAttribute(
      'aria-current',
      'true',
    )

    // Beside the list: a click on another row opens that one.
    await user.click(rowButton(SAMPLE_LEGAL))
    await panel('Sample Legal')
    expect(where()).toBe(`/strategy-meeting?project=${SAMPLE_LEGAL}`)

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(where()).toBe('/strategy-meeting')
    expect(rowButton(SAMPLE_LEGAL)).toHaveFocus()
  })

  it("opens from a card, on its group's tab", async () => {
    const { user } = show({ open: null })
    const talk = await screen.findByRole('region', { name: 'Talk about these first' })
    await user.click(within(talk).getByRole('button', { name: /^Contoso Media/ }))
    const dialog = await panel('Contoso Media')
    expect(where()).toBe(`/strategy-meeting?project=${CONTOSO_MEDIA}&tab=cr`)
    expect(
      within(dialog).getByText('Client relations · To contract this quarter'),
    ).toBeInTheDocument()
    // Client relations' third fact is its place.
    expect(within(dialog).getByText('Location').nextElementSibling).toHaveTextContent('Sydney')
    expect(within(talk).getByRole('button', { name: /^Contoso Media/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(screen.getByRole('tab', { name: /^Client relations/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('marks a late next action with its icon and its words, as the row does', async () => {
    const list = keyProjects()
    const project = findProject(list, NORTHWIND)
    const action = project?.next_action
    if (!project || !action) throw new Error('no Northwind')
    show({
      list,
      panel: () =>
        projectPanel({
          ...project,
          next_action: { ...action, due_on: '2026-12-11', late: true },
        }),
    })
    const dialog = await panel('Northwind Traders')
    const next = within(dialog).getByRole('region', { name: 'Next action' })
    const mark = next.querySelector('[data-slot="badge"]')
    expect(mark).toHaveTextContent('Late · due 11 Dec')
    expect(mark?.querySelector('svg')).not.toBeNull()
    expect(next).toHaveTextContent(/Jo$/)
  })

  it('says so in plain words when the project was taken off the list, with a way back', async () => {
    const gone = projectId(99)
    const { user } = show({
      open: gone,
      more: {
        [`${LIST_PATH}/${gone}`]: () =>
          problem(
            404,
            'project_off_list',
            'Not on the list now',
            "This project was taken off the key projects list, so its panel isn't open any more.",
          ),
      },
    })
    const dialog = await screen.findByRole('dialog', { name: 'Not on the list now' })
    expect(
      await within(dialog).findByRole('heading', {
        name: "This project was taken off the key projects list, so its panel isn't open any more.",
      }),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Go back' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(where()).toBe('/strategy-meeting')
  })

  it('says so in plain words when the project went off the list', async () => {
    const gone = projectId(99)
    show({
      open: gone,
      more: {
        [`${LIST_PATH}/${gone}`]: () =>
          problem(404, 'project_not_found', 'That project is not on the list', 'It was taken off.'),
      },
    })
    const dialog = await screen.findByRole('dialog')
    expect(
      await within(dialog).findByRole('heading', { name: 'This project is off the list.' }),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Someone took it off, or its deal closed in HubSpot.'),
    ).toBeInTheDocument()
  })
})

describe('the panel on a phone', () => {
  it('comes up from the bottom with the same project; Esc leaves Edit first, then closes it', async () => {
    const { user } = show({ width: 390 })
    const dialog = await panel('Northwind Traders')
    expect(dialog).toHaveAttribute('data-slot', 'bottom-sheet')
    expect(dialog.querySelector('[data-slot="project-panel"]')).not.toBeNull()
    expect(within(dialog).getByText('Rating')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /^Open in HubSpot/ })).toBeInTheDocument()
    const edit = () =>
      within(dialog).getByRole('button', { name: 'Edit the group, Focus follow-up and rating' })

    // Inside Edit, Esc is the form's on a phone too: it leaves the form, and the sheet stays.
    await user.click(edit())
    expect(
      within(dialog).getByRole('form', { name: 'Edit: Northwind Traders' }),
    ).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(within(dialog).queryByRole('form')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Northwind Traders' })).toBeInTheDocument()
    expect(where()).toContain('?project=')
    expect(edit()).toHaveFocus()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(where()).toBe('/strategy-meeting')
    })
  })
})

describe('Edit', () => {
  it('sends only what changed, with the version, and reads the list again', async () => {
    const { user, calls } = show()
    const dialog = await panel('Northwind Traders')
    await user.click(
      within(dialog).getByRole('button', { name: 'Edit the group, Focus follow-up and rating' }),
    )
    const form = within(dialog).getByRole('form', { name: 'Edit: Northwind Traders' })
    // The form takes the focus: its first choice.
    expect(within(form).getByRole('radio', { name: 'Business development' })).toHaveFocus()
    expect(within(form).getByRole('switch', { name: 'Focus follow-up' })).not.toBeChecked()
    const rating = within(form).getByRole('radiogroup', { name: 'Rating' })
    expect(within(rating).getByRole('radio', { name: '4' })).toHaveAttribute('aria-checked', 'true')

    await user.click(within(rating).getByRole('radio', { name: '2' }))
    const listReads = calls.filter((call) => call.path === LIST_PATH).length
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(changes(calls)).toEqual([
        expect.objectContaining({
          method: 'PATCH',
          path: `${LIST_PATH}/${NORTHWIND}`,
          body: { version: 1, rating: 2 },
        }),
      ])
    })
    expect(await screen.findByText('Northwind Traders saved.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('form')).toBeNull()
    await waitFor(() => {
      expect(calls.filter((call) => call.path === LIST_PATH).length).toBeGreaterThan(listReads)
    })
  })

  it('moves a project to Client relations without Focus follow-up, and closes with nothing sent when nothing changed', async () => {
    const { user, calls } = show()
    const dialog = await panel('Northwind Traders')
    const edit = () =>
      user.click(
        within(dialog).getByRole('button', { name: 'Edit the group, Focus follow-up and rating' }),
      )
    await edit()
    let form = within(dialog).getByRole('form', { name: 'Edit: Northwind Traders' })
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(dialog).queryByRole('form')).toBeNull()
    expect(changes(calls)).toEqual([])
    // The focus goes back to Edit each time the form goes, Esc included, and the panel stays.
    const editButton = () =>
      within(dialog).getByRole('button', { name: 'Edit the group, Focus follow-up and rating' })
    expect(editButton()).toHaveFocus()
    await edit()
    await user.keyboard('{Escape}')
    expect(within(dialog).queryByRole('form')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Northwind Traders' })).toBeInTheDocument()
    expect(editButton()).toHaveFocus()

    await edit()
    form = within(dialog).getByRole('form', { name: 'Edit: Northwind Traders' })
    await user.click(within(form).getByRole('switch', { name: 'Focus follow-up' }))
    await user.click(within(form).getByRole('radio', { name: 'Client relations' }))
    // Focus follow-up is Business development's.
    expect(within(form).queryByRole('switch', { name: 'Focus follow-up' })).toBeNull()
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(changes(calls).map((call) => call.body)).toEqual([{ version: 1, group: 'cr' }])
    })
  })

  it('says someone else changed it first, and reads it again', async () => {
    const list = keyProjects()
    const project = findProject(list, NORTHWIND)
    if (!project) throw new Error('no Northwind')
    let reads = 0
    const { user } = show({
      list,
      more: {
        [`${LIST_PATH}/${NORTHWIND}`]: (call: { method: string }) => {
          if (call.method === 'GET') {
            reads += 1
            return Response.json(
              projectPanel({
                ...project,
                version: reads === 1 ? 1 : 2,
                rating: reads === 1 ? 4 : 3,
              }),
            )
          }
          return problem(
            409,
            'project_changed',
            'Someone else changed this project',
            'Read it again, then make your change.',
          )
        },
      },
    })
    const dialog = await panel('Northwind Traders')
    await user.click(
      within(dialog).getByRole('button', { name: 'Edit the group, Focus follow-up and rating' }),
    )
    const form = within(dialog).getByRole('form', { name: 'Edit: Northwind Traders' })
    await user.click(within(form).getByRole('radio', { name: '5' }))
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Changed by someone else')
    // The form starts again from what is there now.
    await waitFor(() => {
      expect(
        within(within(dialog).getByRole('form')).getByRole('radio', { name: '3' }),
      ).toHaveAttribute('aria-checked', 'true')
    })
    expect(reads).toBeGreaterThan(1)
  })

  it('shows a fact kept in HubSpot without a control', async () => {
    const list = keyProjects()
    const project = findProject(list, NORTHWIND)
    if (!project) throw new Error('no Northwind')
    const base = projectPanel(project)
    const { user } = show({
      list,
      panel: () => ({
        ...base,
        sources: base.sources.map((source) =>
          source.fact === 'rating'
            ? { ...source, where: 'hubspot' as const, words: "From HubSpot's Rating." }
            : source,
        ),
      }),
    })
    const dialog = await panel('Northwind Traders')
    await user.click(
      within(dialog).getByRole('button', { name: 'Edit the group, Focus follow-up and rating' }),
    )
    const form = within(dialog).getByRole('form', { name: 'Edit: Northwind Traders' })
    expect(within(form).queryByRole('radiogroup', { name: 'Rating' })).toBeNull()
    expect(form).toHaveTextContent('4 of 5 Kept in HubSpot: change it there.')
    expect(within(form).getByRole('radiogroup', { name: 'Group' })).toBeInTheDocument()
  })
})

/** "Take it off the list", by its name for a screen reader. */
function takeOffButton(dialog: HTMLElement, name: string): HTMLElement {
  return within(dialog).getByRole('button', { name: `Take it off the list: ${name}` })
}

describe('Take it off the list', () => {
  it("is beside Edit at the panel's top for the Run tick, and gone from Edit", async () => {
    const { user } = show()
    const dialog = await panel('Northwind Traders')
    const edit = within(dialog).getByRole('button', {
      name: 'Edit the group, Focus follow-up and rating',
    })
    const takeOff = takeOffButton(dialog, 'Northwind Traders')
    expect(takeOff).toHaveTextContent('Take it off the list')
    // One row, over the tabs: Edit, then Take it off the list.
    const row = edit.closest('[data-slot="panel-changes"]')
    expect(row).not.toBeNull()
    expect(row).toContainElement(takeOff)
    expect(edit.compareDocumentPosition(takeOff) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const tabs = within(dialog).getByRole('tablist')
    expect(takeOff.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await user.click(edit)
    const form = within(dialog).getByRole('form', { name: 'Edit: Northwind Traders' })
    expect(within(form).queryByRole('button', { name: /Take it off the list/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Take it off the list/ })).toBeNull()
  })

  it('takes a project off the list for the Run tick at once, with Undo', async () => {
    const { user, calls } = show()
    const dialog = await panel('Northwind Traders')
    await user.click(takeOffButton(dialog, 'Northwind Traders'))

    await waitFor(() => {
      expect(where()).toBe('/strategy-meeting')
    })
    const off = changes(calls)
    expect(off).toEqual([
      expect.objectContaining({
        method: 'DELETE',
        path: `${LIST_PATH}/${NORTHWIND}`,
        search: '?version=1',
      }),
    ])
    const toastLine = await screen.findByText('Northwind Traders is off the list.', {
      exact: false,
    })
    const undo = within(toastLine.closest('[data-sonner-toast]') as HTMLElement).getByRole(
      'button',
      { name: 'Undo' },
    )
    await user.click(undo)
    // The same row comes back, by the version the take off gave: not a new add.
    await waitFor(() => {
      expect(changes(calls).at(-1)).toEqual(
        expect.objectContaining({
          method: 'POST',
          path: `${LIST_PATH}/${NORTHWIND}/restore`,
          body: { version: 2 },
        }),
      )
    })
    expect(
      await screen.findByText('Northwind Traders is back on the list.', { exact: false }),
    ).toBeInTheDocument()
    // One take off and one restore in all: Undo acts once.
    expect(changes(calls)).toHaveLength(2)
  })

  it('sends one request for a double click', async () => {
    const { user, calls } = show()
    const dialog = await panel('Northwind Traders')
    await user.dblClick(takeOffButton(dialog, 'Northwind Traders'))
    await waitFor(() => {
      expect(where()).toBe('/strategy-meeting')
    })
    expect(changes(calls).filter((call) => call.method === 'DELETE')).toHaveLength(1)
  })

  it('takes nothing off when someone else changed it first, and says so', async () => {
    const project = findProject(keyProjects(), NORTHWIND)
    if (!project) throw new Error('no Northwind')
    const { user } = show({
      more: {
        [`${LIST_PATH}/${NORTHWIND}`]: (call: Call) =>
          call.method === 'DELETE'
            ? problem(409, 'project_changed', 'Changed by someone else', 'Read it again.')
            : Response.json(projectPanel(project)),
      },
    })
    const dialog = await panel('Northwind Traders')
    await user.click(takeOffButton(dialog, 'Northwind Traders'))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Changed by someone else')
    expect(where()).toContain(`project=${NORTHWIND}`)
    expect(screen.queryByText('Northwind Traders is off the list.')).toBeNull()
  })

  it.each([
    ['list_full', 'The list is full', 'Take a project off first, then try again.'],
    ['project_changed', 'Someone changed this project', 'Open it again.'],
  ])(
    "says why in the server's words when Undo can't put it back (%s)",
    async (code, title, detail) => {
      const { user } = show({
        more: {
          [`${LIST_PATH}/${NORTHWIND}/restore`]: () => problem(409, code, title, detail),
        },
      })
      const dialog = await panel('Northwind Traders')
      await user.click(takeOffButton(dialog, 'Northwind Traders'))
      const toastLine = await screen.findByText('Northwind Traders is off the list.', {
        exact: false,
      })
      await user.click(
        within(toastLine.closest('[data-sonner-toast]') as HTMLElement).getByRole('button', {
          name: 'Undo',
        }),
      )
      const said = await screen.findByText(title, { exact: false })
      expect(said.closest('[data-sonner-toast]')).toHaveTextContent(detail)
      expect(screen.queryByText('Northwind Traders is back on the list.')).toBeNull()
    },
  )
})

/**
 * A server where taking `id` off works, and the list then comes without it: its row goes, as on
 * the live list. With `late`, the list comes only once `late` is settled.
 */
function takeOffServer(
  id: string,
  list: StrategyProjects = keyProjects(),
  late?: Promise<void>,
): ServeOptions {
  const project = findProject(list, id)
  if (!project) throw new Error(`no project ${id}`)
  const after = keyProjects({ projects: allProjects(list).filter((one) => one.id !== id) })
  let off = false
  return {
    list,
    more: {
      [LIST_PATH]: (call: Call) => {
        if (call.method !== 'GET') return undefined
        if (!off || !late) return Response.json(off ? after : list)
        return late.then(() => Response.json(after)) as unknown as Response
      },
      [`${LIST_PATH}/${id}`]: (call: Call) => {
        if (call.method === 'GET') return Response.json(projectPanel(project))
        off = true
        return Response.json({
          id,
          hubspot_deal_id: project.hubspot_deal_id,
          deal_name: project.deal_name,
          company_name: project.company_name,
          group: project.group,
          focus: project.focus,
          rating: project.rating,
          strategy_on: project.strategy_on,
          on_list: false,
          version: project.version + 1,
        })
      },
    },
  }
}

/** Opens the project from its row, then takes it off the list from the panel's top. */
async function takeOff(
  user: ReturnType<typeof show>['user'],
  id: string,
  name: string,
  { rowGoes = true } = {},
) {
  await screen.findByRole('region', { name: 'Key projects by group' })
  await user.click(rowButton(id))
  const dialog = await panel(name)
  takeOffButton(dialog, name).focus()
  await user.keyboard('{Enter}')
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  if (!rowGoes) return
  await waitFor(() => {
    expect(document.querySelector(`[data-row-id="${id}"]`)).toBeNull()
  })
}

/** Northwind Partners: the last on Business development this quarter. */
const NORTHWIND_PARTNERS = projectId(7)
/** Sample Energy: the one before it. */
const SAMPLE_ENERGY = projectId(6)

// PLAN-V38's review: the row goes with the project, and the focus never drops to the page's top.
describe('the focus after Take it off the list', () => {
  it.each([390, 1440])('moves on to the next row, at %ipx', async (width) => {
    const { user } = show({ width, open: null, ...takeOffServer(NORTHWIND) })
    await takeOff(user, NORTHWIND, 'Northwind Traders')
    await waitFor(() => {
      expect(rowButton(SAMPLE_LEGAL)).toHaveFocus()
    })
  })

  it.each([390, 1440])('moves to the row before, after the last, at %ipx', async (width) => {
    // The Run tick may change every project, Alex's too.
    const list = keyProjects({
      projects: allProjects(keyProjects()).map((one) => ({ ...one, can_change: true })),
    })
    const { user } = show({ width, open: null, ...takeOffServer(NORTHWIND_PARTNERS, list) })
    await takeOff(user, NORTHWIND_PARTNERS, 'Northwind Partners')
    await waitFor(() => {
      expect(rowButton(SAMPLE_ENERGY)).toHaveFocus()
    })
  })

  it.each([390, 1440])(
    'moves on when the list comes after the panel has closed, at %ipx',
    async (width) => {
      let release: () => void = () => undefined
      const late = new Promise<void>((resolve) => {
        release = resolve
      })
      const { user } = show({ width, open: null, ...takeOffServer(NORTHWIND, undefined, late) })
      await takeOff(user, NORTHWIND, 'Northwind Traders', { rowGoes: false })
      // On a laptop the focus moves on at once. On a phone the sheet gives it back to its row,
      // still there while the list comes, and it moves on as the row goes.
      const waitsOn = width < 640 ? NORTHWIND : SAMPLE_LEGAL
      await waitFor(() => {
        expect(rowButton(waitsOn)).toHaveFocus()
      })
      release()
      await waitFor(() => {
        expect(document.querySelector(`[data-row-id="${NORTHWIND}"]`)).toBeNull()
      })
      await waitFor(() => {
        expect(rowButton(SAMPLE_LEGAL)).toHaveFocus()
      })
    },
  )

  it.each([390, 1440])(
    "moves to its section's heading when it was the section's only one, at %ipx",
    async (width) => {
      const full = keyProjects()
      const list = keyProjects({
        projects: allProjects(full).filter(
          (one) => one.id === NORTHWIND || one.section !== 'bd_now',
        ),
      })
      const { user } = show({ width, open: null, ...takeOffServer(NORTHWIND, list) })
      await takeOff(user, NORTHWIND, 'Northwind Traders')
      const section = screen.getByRole('region', { name: 'To handover/strategy this quarter' })
      const heading = within(section).getByRole('button', { expanded: true })
      await waitFor(() => {
        expect(heading).toHaveFocus()
      })
    },
  )
})

describe('who may change a project', () => {
  it("gives a Join tick Edit on their own project, without Take it off, and none on someone else's", async () => {
    const { user } = show({ signIn: person('staff', [JOIN]) })
    const dialog = await panel('Northwind Traders')
    expect(
      within(dialog).getByRole('button', { name: 'Edit the group, Focus follow-up and rating' }),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Take it off the list/ })).toBeNull()

    await user.click(rowButton(SAMPLE_LEGAL))
    const theirs = await panel('Sample Legal')
    expect(within(theirs).queryByRole('button', { name: /^Edit/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Meeting settings' })).toBeNull()
  })

  it('gives a Viewer no Edit, and reads only', async () => {
    const list = keyProjects()
    const viewerList = {
      ...list,
      can_run: false,
      groups: list.groups.map((group) => ({
        ...group,
        sections: group.sections.map((section) => ({
          ...section,
          projects: section.projects.map((project) => ({ ...project, can_change: false })),
        })),
      })),
    }
    const { calls } = show({ signIn: person('viewer', [JOIN, RUN]), list: viewerList })
    const dialog = await panel('Northwind Traders')
    expect(within(dialog).queryByRole('button', { name: /^Edit/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Take it off the list/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Meeting settings' })).toBeNull()
    expect(changes(calls)).toEqual([])
  })

  it('hides Open in HubSpot with no HubSpot user, and the deal page without the Deals tick', async () => {
    const base = person('staff', [JOIN])
    const signIn: SignIn =
      base.state === 'signed_in' ? { ...base, user: { ...base.user, hubspot: 'none' } } : base
    show({ signIn })
    const dialog = await panel('Northwind Traders')
    expect(within(dialog).queryByRole('link', { name: /^Open in HubSpot/ })).toBeNull()
    expect(within(dialog).queryByRole('link', { name: 'Open the deal page' })).toBeNull()
  })
})
