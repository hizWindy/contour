/**
 * A project's panel, as PLAN-V40 Part 6 changes it (T6-3, choices 41 and 42): the four tabs with
 * their counts, by click and by keyboard, and the open one in the address; the Actions tab, whose
 * tick works as the Actions page's does; the Meetings tab, the newest 5 then "Show all"; Previous
 * and Next through the list as it shows, each off at its end; and each tab's empty, loading and
 * failed state. "Take it off the list" is in `panel.test.tsx`. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { Feature } from '@/auth/can'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { STRATEGY_MEETING_PATH } from '../names'
import { strategyPerson as person } from '../now-fixtures'
import {
  keyProjects,
  projectAction,
  projectActionId,
  projectActions,
  projectId,
  projectMeetings,
} from './fixtures'
import KeyProjectsPage from './index'
import { allProjects, findProject, NO_FILTERS, shownGroups } from './model'
import { API, changes, LIST_PATH, problem, serveProjects, type ServeOptions } from './test-server'

const RUN: Feature = 'strategy_meeting.run'
const JOIN: Feature = 'strategy_meeting.join'

/** Northwind Traders: Jo's, the first on Business development this quarter. */
const NORTHWIND = projectId(1)
/** Sample Legal: Sam's, the second. */
const SAMPLE_LEGAL = projectId(2)

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

interface ShowOptions extends ServeOptions {
  signIn?: SignIn
  width?: number
  /** What comes after the page's path: the open project, and its tab. */
  search?: string
}

function show({
  signIn = person('staff', [RUN]),
  width = 1440,
  search = `?project=${NORTHWIND}`,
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
    { queryClient: server.queryClient, route: `${STRATEGY_MEETING_PATH}${search}` },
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

function tab(dialog: HTMLElement, name: string | RegExp): HTMLElement {
  return within(dialog).getByRole('tab', { name })
}

/** The Northwind project of the made-up list. */
function northwind() {
  const project = findProject(keyProjects(), NORTHWIND)
  if (!project) throw new Error('no Northwind')
  return project
}

/** An answer that comes only when `release` is called. */
function held<T>(answer: () => T): { wait: Promise<T>; release: () => void } {
  let release: () => void = () => undefined
  const wait = new Promise<void>((resolve) => {
    release = resolve
  }).then(answer)
  return { wait, release }
}

afterEach(() => {
  toast.dismiss()
})

describe('the four tabs', () => {
  it('shows Status, Actions, Meetings and Win plan with their counts, and opens each by click', async () => {
    const { user, calls } = show()
    const dialog = await panel('Northwind Traders')
    const list = within(dialog).getByRole('tablist', { name: "The project's tabs" })
    expect(
      within(list)
        .getAllByRole('tab')
        .map((one) => one.getAttribute('aria-label') ?? one.textContent),
    ).toEqual(['Status', 'Actions 3', 'Meetings 2', 'Win plan'])
    // The count shows beside its name, not only for a screen reader.
    expect(tab(dialog, 'Actions 3')).toHaveTextContent('Actions3')
    expect(tab(dialog, 'Status')).toHaveAttribute('aria-selected', 'true')
    // Neither list is asked for until its tab opens.
    expect(calls.some((call) => call.path.endsWith('/actions'))).toBe(false)
    expect(calls.some((call) => call.path.endsWith('/meetings'))).toBe(false)

    await user.click(tab(dialog, 'Actions 3'))
    expect(tab(dialog, 'Actions 3')).toHaveAttribute('aria-selected', 'true')
    expect(
      await within(dialog).findByRole('list', { name: "The project's actions" }),
    ).toBeInTheDocument()

    await user.click(tab(dialog, 'Meetings 2'))
    expect(
      await within(dialog).findByRole('list', { name: "The project's meetings" }),
    ).toBeInTheDocument()

    await user.click(tab(dialog, 'Win plan'))
    expect(within(dialog).getByRole('tabpanel', { name: 'Win plan' })).toBeInTheDocument()

    await user.click(tab(dialog, 'Status'))
    expect(within(dialog).getByRole('tabpanel', { name: 'Status' })).toBeInTheDocument()
  })

  it('moves between the tabs with the arrow keys, Home and End', async () => {
    const { user } = show()
    const dialog = await panel('Northwind Traders')
    tab(dialog, 'Status').focus()

    /** The tab the keys landed on is open, and in the address. */
    const opened = async (name: string, address: string): Promise<void> => {
      expect(tab(dialog, name)).toHaveFocus()
      await waitFor(() => {
        expect(tab(dialog, name)).toHaveAttribute('aria-selected', 'true')
      })
      expect(where()).toBe(`/strategy-meeting?project=${NORTHWIND}${address}`)
    }

    await user.keyboard('{ArrowRight}')
    await opened('Actions 3', '&panel=actions')
    await user.keyboard('{End}')
    await opened('Win plan', '&panel=win-plan')
    await user.keyboard('{ArrowLeft}')
    await opened('Meetings 2', '&panel=meetings')
    // Status is the panel's own tab: it leaves the address.
    await user.keyboard('{Home}')
    await opened('Status', '')
  })

  it('keeps the open tab in the address, so a reload and Back open it again', async () => {
    show({ search: `?project=${NORTHWIND}&panel=meetings` })
    const dialog = await panel('Northwind Traders')
    expect(tab(dialog, 'Meetings 2')).toHaveAttribute('aria-selected', 'true')
    expect(
      await within(dialog).findByRole('list', { name: "The project's meetings" }),
    ).toBeInTheDocument()
  })

  it('takes the tab out of the address with the project as the panel closes', async () => {
    const { user } = show({ search: `?project=${NORTHWIND}&panel=actions&tab=cr` })
    await panel('Northwind Traders')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(where()).toBe('/strategy-meeting?tab=cr')
    })
  })

  it('opens on Status from a row, whatever tab the panel was on', async () => {
    const { user } = show({ search: `?project=${NORTHWIND}&panel=actions` })
    await panel('Northwind Traders')
    const row = document.querySelector<HTMLElement>(`[data-row-id="${SAMPLE_LEGAL}"] button`)
    if (!row) throw new Error('no row')
    await user.click(row)
    const dialog = await panel('Sample Legal')
    expect(tab(dialog, 'Status')).toHaveAttribute('aria-selected', 'true')
    expect(where()).toBe(`/strategy-meeting?project=${SAMPLE_LEGAL}`)
  })

  it('has the same four tabs in the sheet on a phone', async () => {
    const { user } = show({ width: 390 })
    const dialog = await panel('Northwind Traders')
    expect(within(dialog).getAllByRole('tab')).toHaveLength(4)
    await user.click(tab(dialog, 'Actions 3'))
    expect(
      await within(dialog).findByRole('list', { name: "The project's actions" }),
    ).toBeInTheDocument()
    expect(where()).toContain('panel=actions')
  })
})

describe('the Actions tab', () => {
  const ACTIONS = `?project=${NORTHWIND}&panel=actions`
  const LATE = projectActionId(NORTHWIND, 1)
  const OPEN = projectActionId(NORTHWIND, 2)

  async function actionsList(): Promise<HTMLElement> {
    const dialog = await panel('Northwind Traders')
    return within(dialog).findByRole('list', { name: "The project's actions" })
  }

  it("lists the project's actions, the open ones first, and opens Actions on the project by its own name", async () => {
    show({ search: ACTIONS })
    const list = await actionsList()
    const rows = [...list.querySelectorAll('[data-action-row]')]
    expect(rows.map((row) => row.querySelector('[data-part="what"]')?.textContent)).toEqual([
      'Call the CFO about the new strategy date',
      'Send the fee proposal',
      'Book the site walk',
    ])
    expect(rows[0]).toHaveTextContent('Late · due Fri 18 Dec')
    expect(rows[2]).toHaveTextContent('Done · in HubSpot')
    const dialog = screen.getByRole('dialog', { name: 'Northwind Traders' })
    expect(dialog).toHaveTextContent('2 to do · 1 late · 1 done')
    expect(within(dialog).getByRole('link', { name: 'Show these on Actions' })).toHaveAttribute(
      'href',
      // The project's own name, its deal's, not its company's (K-REVIEW finding 9).
      '/strategy-meeting/actions?view=everyone&q=Head+office+over+two+levels',
    )
  })

  it('ticks an action as the Actions page does: at once, with Undo and where it was made', async () => {
    const { user, calls } = show({ search: ACTIONS })
    const list = await actionsList()
    await user.click(within(list).getByRole('checkbox', { name: 'Done: Send the fee proposal' }))

    // The same route as the Actions page's tick.
    await waitFor(() => {
      expect(changes(calls)).toEqual([
        expect.objectContaining({ method: 'POST', path: `${API}/actions/${OPEN}/done` }),
      ])
    })
    // At once: the row is done, with no tick, where it was.
    const row = list.querySelector(`[data-action-row="${OPEN}"]`) as HTMLElement
    expect(within(row).queryByRole('checkbox')).toBeNull()
    expect(row).toHaveTextContent(/Done/)
    // The message, with where it was made and Undo.
    const message = (await screen.findByText('Ticked: Send the fee proposal')).closest(
      '[data-sonner-toast]',
    ) as HTMLElement
    await waitFor(() => {
      expect(message).toHaveTextContent('Done, and its HubSpot task too.')
    })

    await user.click(within(message).getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(changes(calls).at(-1)).toEqual(
        expect.objectContaining({ method: 'POST', path: `${API}/actions/${OPEN}/reopen` }),
      )
    })
    // Open again at once, its tick back.
    await waitFor(() => {
      expect(
        within(list).getByRole('checkbox', { name: 'Done: Send the fee proposal' }),
      ).not.toBeChecked()
    })
    expect(await screen.findByText('Open again: Send the fee proposal')).toBeInTheDocument()
  })

  it('keeps a ticked row in its place, with its own Undo, and the focus in the row', async () => {
    const { user, calls } = show({ search: ACTIONS })
    const list = await actionsList()
    within(list)
      .getByRole('checkbox', { name: 'Done: Call the CFO about the new strategy date' })
      .focus()
    await user.keyboard(' ')

    const row = list.querySelector(`[data-action-row="${LATE}"]`) as HTMLElement
    expect(row).toHaveFocus()
    // Read again, it is still the first row: nothing jumps.
    const undo = await within(row).findByRole('button', {
      name: 'Undo: Call the CFO about the new strategy date',
    })
    await waitFor(() => {
      expect(row).toHaveTextContent('Done · in HubSpot')
    })
    expect(list.querySelector('[data-action-row]')).toBe(row)

    await user.click(undo)
    await waitFor(() => {
      expect(changes(calls).at(-1)).toEqual(
        expect.objectContaining({ method: 'POST', path: `${API}/actions/${LATE}/reopen` }),
      )
    })
    await waitFor(() => {
      expect(
        within(list).getByRole('checkbox', {
          name: 'Done: Call the CFO about the new strategy date',
        }),
      ).not.toBeChecked()
    })
  })

  it("says why in the server's words when a tick is refused, and shows the row open again", async () => {
    const { user } = show({
      search: ACTIONS,
      refuseAction: () =>
        problem(
          409,
          'hubspot_writing_off',
          "The action wasn't ticked",
          'Sending to HubSpot is off right now.',
        ),
    })
    const list = await actionsList()
    await user.click(within(list).getByRole('checkbox', { name: 'Done: Send the fee proposal' }))
    expect(
      await screen.findByText("The action wasn't ticked", { exact: false }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(
        within(list).getByRole('checkbox', { name: 'Done: Send the fee proposal' }),
      ).not.toBeChecked()
    })
    await waitFor(() => {
      expect(screen.queryByText('Ticked: Send the fee proposal')).toBeNull()
    })
  })

  it("has no tick for a Viewer, or on someone else's action", async () => {
    const project = northwind()
    // A Viewer: no tick column at all, and no line about ticking.
    const viewer = show({
      signIn: person('viewer', [JOIN, RUN]),
      search: ACTIONS,
      actions: (id) =>
        id === NORTHWIND
          ? projectActions(project, [projectAction(project, 2, { can_change: false })])
          : undefined,
    })
    let list = await actionsList()
    expect(within(list).queryByRole('checkbox')).toBeNull()
    expect(list.querySelector('[data-part="tick"]')).toBeNull()
    expect(screen.queryByText(/ticking it here also ticks it on Tasks/)).toBeNull()
    viewer.unmount()

    // A rep: a tick on their own action only.
    show({
      signIn: person('staff', [JOIN]),
      search: ACTIONS,
      actions: (id) =>
        id === NORTHWIND
          ? projectActions(project, [
              projectAction(project, 1, { what: 'Mine to do', can_change: true }),
              projectAction(project, 2, { what: "Sam's to do", can_change: false }),
            ])
          : undefined,
    })
    list = await actionsList()
    expect(within(list).getByRole('checkbox', { name: 'Done: Mine to do' })).toBeInTheDocument()
    expect(within(list).queryByRole('checkbox', { name: "Done: Sam's to do" })).toBeNull()
  })

  it('says so when the project has no actions yet', async () => {
    const project = northwind()
    show({
      search: ACTIONS,
      actions: (id) => (id === NORTHWIND ? projectActions(project, []) : undefined),
    })
    const dialog = await panel('Northwind Traders')
    expect(
      await within(dialog).findByRole('heading', { name: 'No actions yet.' }),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('They come from the meeting.')).toBeInTheDocument()
  })

  it('says it is loading while the actions come, and Try again when they fail', async () => {
    const project = northwind()
    const late = held(() => Response.json(projectActions(project)))
    const first = show({
      search: ACTIONS,
      actions: (id) => (id === NORTHWIND ? late.wait : undefined),
    })
    let dialog = await panel('Northwind Traders')
    expect(await within(dialog).findByText("Loading the project's actions.")).toBeInTheDocument()
    late.release()
    expect(
      await within(dialog).findByRole('list', { name: "The project's actions" }),
    ).toBeInTheDocument()
    first.unmount()

    let fails = true
    const { user } = show({
      search: ACTIONS,
      actions: (id) => {
        if (id !== NORTHWIND) return undefined
        return fails
          ? problem(500, 'server_error', 'Something went wrong', 'Try again in a moment.')
          : projectActions(project)
      },
    })
    dialog = await panel('Northwind Traders')
    expect(
      await within(dialog).findByText("This project's actions couldn't be loaded right now."),
    ).toBeInTheDocument()
    fails = false
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(
        within(dialog).queryByText("This project's actions couldn't be loaded right now."),
      ).toBeNull()
    })
  })
})

describe('the Meetings tab', () => {
  const MEETINGS = `?project=${NORTHWIND}&panel=meetings`

  it('lists each meeting, the newest first: what was said, the actions agreed and the changes agreed', async () => {
    show({ search: MEETINGS })
    const dialog = await panel('Northwind Traders')
    const list = await within(dialog).findByRole('list', { name: "The project's meetings" })
    const meetings = [...list.querySelectorAll<HTMLElement>('[data-slot="project-meeting"]')]
    expect(
      meetings.map((meeting) => within(meeting).getByRole('heading', { level: 3 }).textContent),
    ).toEqual(['15 Dec', '8 Dec'])
    const newest = meetings[0]
    expect(newest).toHaveTextContent('What was said')
    expect(newest).toHaveTextContent('The board picks between two buildings on 18 Dec.')
    expect(newest).toHaveTextContent('Actions agreed')
    expect(newest).toHaveTextContent('Call the CFO about the new strategy date')
    expect(newest).toHaveTextContent('Jo Sample · by 18 Dec · Late')
    expect(newest).toHaveTextContent('Changes agreed')
    expect(newest).toHaveTextContent('Close date: Fri 12 Feb 2027 to Fri 12 Mar 2027')
    expect(newest).toHaveTextContent('In HubSpot')
    // An older one with a note only: no empty headings.
    expect(meetings[1]).not.toHaveTextContent('Actions agreed')
    expect(meetings[1]).not.toHaveTextContent('Changes agreed')
    expect(within(dialog).queryByRole('button', { name: /^Show all/ })).toBeNull()
  })

  it('shows the newest 5, then Show all reads the rest and moves the focus to the first new one', async () => {
    const project = northwind()
    const { user, calls } = show({
      search: MEETINGS,
      meetings: (id, limit) => (id === NORTHWIND ? projectMeetings(project, 8, limit) : undefined),
    })
    const dialog = await panel('Northwind Traders')
    const list = await within(dialog).findByRole('list', { name: "The project's meetings" })
    expect(list.querySelectorAll('[data-slot="project-meeting"]')).toHaveLength(5)
    expect(dialog).toHaveTextContent('The newest 5 of 8 meetings.')
    const asks = (): string[] =>
      calls.filter((call) => call.path.endsWith('/meetings')).map((call) => call.search)
    expect(asks()).toEqual(['?limit=5'])

    await user.click(within(dialog).getByRole('button', { name: 'Show all 8' }))
    await waitFor(() => {
      expect(list.querySelectorAll('[data-slot="project-meeting"]')).toHaveLength(8)
    })
    expect(asks()).toEqual(['?limit=5', '?limit=100'])
    expect(within(dialog).queryByRole('button', { name: /^Show all/ })).toBeNull()
    expect(list.querySelectorAll('[data-slot="project-meeting"]')[5]).toHaveFocus()
  })

  it('says so when no meeting has talked about the project yet', async () => {
    const project = northwind()
    show({
      search: MEETINGS,
      meetings: (id, limit) => (id === NORTHWIND ? projectMeetings(project, 0, limit) : undefined),
    })
    const dialog = await panel('Northwind Traders')
    expect(
      await within(dialog).findByRole('heading', {
        name: 'No meeting has talked about this project yet.',
      }),
    ).toBeInTheDocument()
  })

  it('says it is loading while the meetings come, and Try again when they fail', async () => {
    const project = northwind()
    const late = held(() => Response.json(projectMeetings(project, 2, 5)))
    const first = show({
      search: MEETINGS,
      meetings: (id) => (id === NORTHWIND ? late.wait : undefined),
    })
    let dialog = await panel('Northwind Traders')
    expect(await within(dialog).findByText("Loading the project's meetings.")).toBeInTheDocument()
    late.release()
    expect(
      await within(dialog).findByRole('list', { name: "The project's meetings" }),
    ).toBeInTheDocument()
    first.unmount()

    let fails = true
    const { user } = show({
      search: MEETINGS,
      meetings: (id, limit) => {
        if (id !== NORTHWIND) return undefined
        return fails
          ? problem(500, 'server_error', 'Something went wrong', 'Try again in a moment.')
          : projectMeetings(project, 2, limit)
      },
    })
    dialog = await panel('Northwind Traders')
    expect(
      await within(dialog).findByText("This project's meetings couldn't be loaded right now."),
    ).toBeInTheDocument()
    fails = false
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }))
    expect(
      await within(dialog).findByRole('list', { name: "The project's meetings" }),
    ).toBeInTheDocument()
  })
})

describe('Previous and Next', () => {
  function steps(dialog: HTMLElement) {
    const group = within(dialog).getByRole('group', { name: 'Step through the projects' })
    return {
      group,
      previous: within(group).getByRole('button', { name: 'Previous project' }),
      next: within(group).getByRole('button', { name: 'Next project' }),
    }
  }

  it("step through the list in its order, with the project's place, each off at its end", async () => {
    const { user, list } = show()
    const all = allProjects(list)
    let dialog = await panel('Northwind Traders')
    let at = steps(dialog)
    expect(at.group).toHaveTextContent(`1 of ${String(all.length)}`)
    // At the first, Previous is off: it stays in the Tab order, and does nothing.
    expect(at.previous).toHaveAttribute('aria-disabled', 'true')
    expect(at.next).not.toHaveAttribute('aria-disabled')
    await user.click(at.previous)
    expect(where()).toBe(`/strategy-meeting?project=${NORTHWIND}`)

    await user.click(at.next)
    dialog = await panel('Sample Legal')
    at = steps(dialog)
    expect(at.group).toHaveTextContent(`2 of ${String(all.length)}`)
    expect(where()).toBe(`/strategy-meeting?project=${SAMPLE_LEGAL}`)
    expect(at.previous).not.toHaveAttribute('aria-disabled')
    // The focus stays on Next, to step again.
    expect(at.next).toHaveFocus()

    await user.click(at.previous)
    dialog = await panel('Northwind Traders')
    expect(steps(dialog).group).toHaveTextContent(`1 of ${String(all.length)}`)
  })

  it('turns Next off at the last project, on its own group', async () => {
    const all = allProjects(keyProjects())
    const last = all.at(-1)
    const before = all.at(-2)
    if (!last || !before) throw new Error('no projects')
    const { user } = show({ search: `?project=${last.id}&tab=cr` })
    let dialog = await panel(last.company_name ?? last.deal_name)
    let at = steps(dialog)
    expect(at.group).toHaveTextContent(`${String(all.length)} of ${String(all.length)}`)
    expect(at.next).toHaveAttribute('aria-disabled', 'true')
    expect(at.previous).not.toHaveAttribute('aria-disabled')

    await user.click(at.previous)
    dialog = await panel(before.company_name ?? before.deal_name)
    at = steps(dialog)
    expect(at.group).toHaveTextContent(`${String(all.length - 1)} of ${String(all.length)}`)
  })

  it('crosses from Business development to Client relations, and the list shows that group', async () => {
    const all = allProjects(keyProjects())
    const lastBd = all.filter((one) => one.group === 'bd').at(-1)
    const firstCr = all.find((one) => one.group === 'cr')
    if (!lastBd || !firstCr) throw new Error('no projects')
    const { user } = show({ search: `?project=${lastBd.id}` })
    const dialog = await panel(lastBd.company_name ?? lastBd.deal_name)
    await user.click(steps(dialog).next)
    await panel(firstCr.company_name ?? firstCr.deal_name)
    expect(where()).toBe(`/strategy-meeting?project=${firstCr.id}&tab=cr`)
    expect(document.querySelector(`[data-row-id="${firstCr.id}"]`)).not.toBeNull()
  })

  it('follow the filters: only what the search leaves', async () => {
    const { user, list } = show({ search: '' })
    // What the list's own search leaves, in its order.
    const matches = shownGroups(list, { ...NO_FILTERS, words: 'northwind' }).flatMap((group) =>
      group.sections.flatMap((section) => section.projects),
    )
    expect(matches.length).toBeGreaterThan(1)
    expect(matches.length).toBeLessThan(allProjects(list).length)
    const [first, second] = matches
    if (!first || !second) throw new Error('no matches')

    await user.type(await screen.findByRole('searchbox'), 'northwind')
    // The search waits 250ms after the last key.
    await waitFor(() => {
      expect(document.querySelector(`[data-row-id="${SAMPLE_LEGAL}"]`)).toBeNull()
    })
    const row = document.querySelector<HTMLElement>(`[data-row-id="${first.id}"] button`)
    if (!row) throw new Error('no row')
    await user.click(row)
    let dialog = await panel(first.company_name ?? first.deal_name)
    expect(steps(dialog).group).toHaveTextContent(`1 of ${String(matches.length)}`)

    await user.click(steps(dialog).next)
    dialog = await panel(second.company_name ?? second.deal_name)
    expect(steps(dialog).group).toHaveTextContent(`2 of ${String(matches.length)}`)
    expect(where()).toContain(`project=${second.id}`)
  })

  it('keep the tab the panel is on', async () => {
    const { user } = show({ search: `?project=${NORTHWIND}&panel=actions` })
    let dialog = await panel('Northwind Traders')
    await user.click(steps(dialog).next)
    dialog = await panel('Sample Legal')
    expect(tab(dialog, 'Actions 3')).toHaveAttribute('aria-selected', 'true')
    expect(where()).toBe(`/strategy-meeting?project=${SAMPLE_LEGAL}&panel=actions`)
  })

  it('work by keyboard, and are in the sheet on a phone', async () => {
    const { user } = show({ width: 390 })
    let dialog = await panel('Northwind Traders')
    steps(dialog).next.focus()
    await user.keyboard('{Enter}')
    dialog = await panel('Sample Legal')
    expect(steps(dialog).group).toHaveTextContent(/^2 of /)
  })

  it('are not there for a project that is not on the list as it shows', async () => {
    const gone = projectId(99)
    show({
      search: `?project=${gone}`,
      more: {
        [`${LIST_PATH}/${gone}`]: () =>
          problem(404, 'project_not_found', 'That project is not on the list', 'It was taken off.'),
      },
    })
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByRole('heading', { name: 'This project is off the list.' })
    expect(within(dialog).queryByRole('group', { name: 'Step through the projects' })).toBeNull()
  })
})
