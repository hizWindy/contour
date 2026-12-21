/**
 * Actions' search, and a project's name that opens its panel (PLAN-V40 T6-4, choices 43 and 44):
 * the search goes to the server 250ms after the last key, the page says what it hides with "Show
 * all", each tab says how many it found, `?q=` is kept by Back, a reload and a link, and a name
 * opens the panel by click and by keyboard, with the focus back on the name as it closes. That the
 * server finds an action by its words, its project, its company and its owner, past the rows one
 * read holds, is the backend's own test (`test_actions_api.py`). Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { strategyProject } from '../projects/fixtures'
import { alsoServePanel, LIST_PATH } from '../projects/test-server'
import { allActions } from './fixtures'
import ActionsPage from './index'
import { BASE, RUN, sam, serveActions, type ActionsServer } from './test-server'

const PATH = '/strategy-meeting/actions'

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function where(): string {
  return screen.getByTestId('where').textContent
}

/** Sam with the Run tick, under Everyone unless the address says otherwise. */
function openPage(route = `${PATH}?view=everyone`, options: ActionsServer = {}) {
  asWidth(1440)
  const server = serveActions({ signIn: sam('staff', [RUN]), ...options })
  const rendered = renderWithProviders(
    <>
      <Routes>
        <Route path={PATH} element={<ActionsPage />} />
      </Routes>
      <Where />
    </>,
    { queryClient: server.queryClient, route },
  )
  return { ...server, ...rendered }
}

async function box(): Promise<HTMLInputElement> {
  return screen.findByRole('searchbox', { name: 'Search actions' })
}

/** The searches the server was asked, in order: each read's `q`, or null for none. */
function asked(calls: readonly { path: string; search: string }[]): (string | null)[] {
  return calls
    .filter((call) => call.path === BASE)
    .map((call) => new URLSearchParams(call.search).get('q'))
}

function rows(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[data-action-row]')]
    .filter((row) => !row.closest('[inert]'))
    .map((row) => row.querySelector('[data-part="what"]')?.textContent ?? '')
}

afterEach(() => {
  toast.dismiss()
})

describe("Actions' search", () => {
  it('asks the server once, 250ms after the last key, and shows what it found', async () => {
    const { user, calls } = openPage()
    const search = await box()
    expect(search).toHaveAttribute('placeholder', 'Search actions, projects or people')
    expect(search).toHaveAttribute('maxlength', '100')

    await user.type(search, 'northwind')
    // What is typed shows at once: the server hears nothing while the keys come.
    expect(search).toHaveValue('northwind')
    await waitFor(() => {
      expect(asked(calls)).toContain('northwind')
    })
    // One read for the whole word on this tab, not one for each key.
    expect(asked(calls).filter((q) => q !== null && q !== 'northwind')).toEqual([])
    const wanted = allActions()
      .filter((one) => one.company === 'Northwind' && one.status === 'open')
      .filter((one) => one.group === 'late' || one.group === 'this_week')
      .map((one) => one.what)
    expect(wanted.length).toBeGreaterThan(0)
    await waitFor(() => {
      expect(rows().sort()).toEqual([...wanted].sort())
    })
  })

  it('says what it hides, with Show all, which clears the search and takes the focus to the box', async () => {
    const { user } = openPage()
    const search = await box()
    const before = await waitFor(() => {
      expect(rows().length).toBeGreaterThan(1)
      return rows().length
    })
    expect(screen.queryByText(/^Showing \d+ of \d+ actions?\.$/)).toBeNull()

    await user.type(search, 'northwind')
    const line = await screen.findByText(/^Showing \d+ of \d+ actions\.$/)
    expect(line).toHaveTextContent(`Showing ${String(rows().length)} of ${String(before)} actions.`)
    expect(rows().length).toBeLessThan(before)

    await user.click(
      within(line.closest('[data-slot="search-line"]') as HTMLElement).getByRole('button', {
        name: 'Show all',
      }),
    )
    await waitFor(() => {
      expect(rows()).toHaveLength(before)
    })
    expect(search).toHaveValue('')
    expect(search).toHaveFocus()
    expect(screen.queryByText(/^Showing \d+ of \d+ actions?\.$/)).toBeNull()
    expect(where()).toBe(`${PATH}?view=everyone`)
  })

  it('keeps the search in the address, so Back, a reload and a link open it again', async () => {
    const { user, calls } = openPage(`${PATH}?view=everyone&q=Northwind`)
    const search = await box()
    // A reload, or a link like "Show these on Actions": the box and the read both have it.
    expect(search).toHaveValue('Northwind')
    await waitFor(() => {
      expect(asked(calls)).toContain('Northwind')
    })
    expect(asked(calls)).not.toContain(null)
    await screen.findByText(/^Showing \d+ of \d+ actions\.$/)

    // Typing writes it to the address in place, with the view and the tab kept.
    await user.clear(search)
    await user.type(search, 'jo  sample ')
    await waitFor(() => {
      expect(where()).toBe(`${PATH}?view=everyone&q=jo+sample`)
    })
    // As typed in the box: only the address has it tidied.
    expect(search).toHaveValue('jo  sample ')

    await user.click(screen.getByRole('tab', { name: /^Later/ }))
    await waitFor(() => {
      expect(where()).toBe(`${PATH}?view=everyone&q=jo+sample&tab=later`)
    })
    expect(search).toHaveValue('jo  sample ')
  })

  it('says how many it found on each tab, and keeps the tiles and the counts as they are', async () => {
    const { user } = openPage()
    const search = await box()
    const tabs = screen.getByRole('tablist', { name: 'Which actions' })
    const late = document.querySelector('[data-tile="late"]')?.textContent
    const whose = screen.getByRole('radiogroup', { name: 'Whose actions' }).textContent
    expect(tabs.querySelector('[data-slot="tab-found"]')).toBeNull()

    await user.type(search, 'northwind')
    await waitFor(() => {
      expect(tabs.querySelectorAll('[data-slot="tab-found"]')).toHaveLength(3)
    })
    const found = [...tabs.querySelectorAll('[data-slot="tab-found"]')].map(
      (one) => one.textContent,
    )
    expect(found.every((words) => /^\d+ found$/.test(words))).toBe(true)
    expect(found[0]).toBe(`${String(rows().length)} found`)
    // The tiles and Mine and Everyone count every action, searched or not.
    expect(document.querySelector('[data-tile="late"]')?.textContent).toBe(late)
    expect(screen.getByRole('radiogroup', { name: 'Whose actions' }).textContent).toBe(whose)
  })

  it('says so when nothing matches, with Show all', async () => {
    const { user } = openPage()
    const search = await box()
    await user.type(search, 'zzzz')
    expect(
      await screen.findByRole('heading', { name: 'No action matches your search.' }),
    ).toBeInTheDocument()
    expect(rows()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Show all' }))
    await waitFor(() => {
      expect(rows().length).toBeGreaterThan(0)
    })
    expect(search).toHaveValue('')
  })

  it('says where the search did find something when this tab has none', async () => {
    // Only a later action is Tailspin's.
    const later = allActions().find((one) => one.group === 'later' && one.status === 'open')
    if (!later) throw new Error('no later action')
    const { user } = openPage()
    await user.type(await box(), later.what)
    expect(
      await screen.findByRole('heading', { name: 'No action matches your search.' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/^\d+ in Later/)).toBeInTheDocument()
  })
})

describe("a project's name on Actions", () => {
  /** The first late action under Everyone, and its project as the panel reads it. */
  function northwind() {
    const action = allActions().find((one) => one.company === 'Northwind')
    if (!action?.project_id) throw new Error('no Northwind action')
    const project = strategyProject({
      id: action.project_id,
      company_name: 'Northwind',
      deal_name: action.project ?? 'New head office',
    })
    return { action, project }
  }

  it('opens the panel in place by click, and gives the focus back to the name as it closes', async () => {
    const { project } = northwind()
    const { user } = openPage()
    const panelCalls = alsoServePanel(project)
    const [name] = await screen.findAllByRole('button', { name: 'Northwind' })
    if (!name) throw new Error('no name')
    expect(name).toHaveAttribute('aria-haspopup', 'dialog')
    // Nothing of the panel is asked for until a name is pressed.
    expect(panelCalls).toEqual([])

    await user.click(name)
    const dialog = await screen.findByRole('dialog', { name: 'Northwind' })
    await within(dialog).findByRole('tab', { name: 'Status' })
    expect(where()).toBe(`${PATH}?view=everyone&project=${project.id}`)
    expect(panelCalls.map((call) => call.path)).toContain(`${LIST_PATH}/${project.id}`)
    // No Previous and Next here: this page has no list of projects to follow.
    expect(within(dialog).queryByRole('group', { name: 'Step through the projects' })).toBeNull()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(where()).toBe(`${PATH}?view=everyone`)
    expect(name).toHaveFocus()
  })

  it('opens the panel by keyboard, on the tab the address names', async () => {
    const { project } = northwind()
    const { user } = openPage()
    alsoServePanel(project)
    const [name] = await screen.findAllByRole('button', { name: 'Northwind' })
    if (!name) throw new Error('no name')
    name.focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Northwind' })
    await user.click(await within(dialog).findByRole('tab', { name: 'Meetings 2' }))
    expect(where()).toBe(`${PATH}?view=everyone&project=${project.id}&panel=meetings`)
    expect(
      await within(dialog).findByRole('list', { name: "The project's meetings" }),
    ).toBeInTheDocument()
    // The page's own tabs and the panel's keep to their own places in the address.
    expect(screen.getByRole('tab', { name: /^To do now/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('opens from the address, as a reload or a link does', async () => {
    const { project } = northwind()
    asWidth(1440)
    const server = serveActions({ signIn: sam('staff', [RUN]) })
    alsoServePanel(project)
    renderWithProviders(
      <Routes>
        <Route path={PATH} element={<ActionsPage />} />
      </Routes>,
      {
        queryClient: server.queryClient,
        route: `${PATH}?view=everyone&project=${project.id}&panel=actions`,
      },
    )
    const dialog = await screen.findByRole('dialog', { name: 'Northwind' })
    expect(await within(dialog).findByRole('tab', { name: 'Actions 3' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    // In the panel's own Actions tab the name is plain words: it is this project's already.
    const list = await within(dialog).findByRole('list', { name: "The project's actions" })
    expect(within(list).queryByRole('button', { name: 'Northwind' })).toBeNull()
  })

  it('says so in plain words for a project that is off the list, with a way back', async () => {
    const { project } = northwind()
    const { user } = openPage()
    alsoServePanel(project, { gone: true })
    const [name] = await screen.findAllByRole('button', { name: 'Northwind' })
    if (!name) throw new Error('no name')
    await user.click(name)
    // Named, though no row here names it (K-REVIEW finding 13).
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
    expect(where()).not.toContain('project=')
  })

  it('leaves an action with no project as plain words', async () => {
    const rowsNow = allActions().map((one, index) =>
      index === 0 ? { ...one, project_id: null } : one,
    )
    const first = rowsNow[0]
    if (!first) throw new Error('no action')
    const { state } = openPage()
    state.rows = rowsNow
    await box()
    const row = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(`[data-action-row="${first.id}"]`)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(row).toHaveTextContent(first.from_words)
  })
})
