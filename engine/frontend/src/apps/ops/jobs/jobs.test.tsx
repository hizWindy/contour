/**
 * The Jobs page (PLAN-V35 T4-3), against the fake backend: the list and its marks, the filters in
 * the address, each state (loading, the two empties, an error, no access), a job's panel (a stage
 * move with Undo, a move to Done, an edit, a variation, the history), someone else's change (409:
 * a stage move, a form, a variation and a delete all carry the job's version), a Viewer, delete
 * and restore, an Admin's deleted jobs, Add a job and the old tool's file. Made-up names only.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/api/client'
import { jobCsvForm } from '@/api/hooks/ops'
import { queryKeys } from '@/api/query'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { fileProblem, MAX_BYTES } from './csv-file'
import { BAD_FILE, JOBS_API, opsServer, sentTo, type OpsServer } from './fake-server'
import {
  csvPreview,
  EASTWIND_ID,
  JO,
  JOBS,
  LOGISTICS_ID,
  NORTHWIND,
  NORTHWIND_ID,
  NOW,
  PAT,
  SOUTHWIND_ID,
  TODAY,
  VARIATION_ID,
} from './fixtures'
import JobsPage from './index'

beforeEach(() => {
  asLaptop()
  // Only the date: the timers stay real.
  vi.setSystemTime(NOW)
})

afterEach(() => {
  toast.dismiss()
})

function renderJobs(path = '/ops/jobs') {
  const router = createMemoryRouter([{ path: '/ops/jobs', element: <JobsPage /> }], {
    initialEntries: [path],
  })
  const result = renderWithProviders(<RouterProvider router={router} />, { withRouter: false })
  return { ...result, router }
}

function rowsOf(list: HTMLElement): HTMLElement[] {
  return within(list)
    .getAllByRole('listitem')
    .filter((row) => row.hasAttribute('data-row-id'))
}

function names(list: HTMLElement): string[] {
  return rowsOf(list).map((row) => within(row).getByRole('link').textContent)
}

async function jobsList(): Promise<HTMLElement> {
  const list = await screen.findByRole('list', { name: 'Jobs' })
  await waitFor(() => {
    expect(rowsOf(list).length).toBeGreaterThan(0)
  })
  return list
}

function rowOf(list: HTMLElement, jobId: string): HTMLElement {
  const row = rowsOf(list).find((item) => item.dataset.rowId === jobId)
  if (!row) throw new Error(`No row for ${jobId}`)
  return row
}

function lists(server: OpsServer): URLSearchParams[] {
  return sentTo(server, 'GET', JOBS_API).map((one) => one.search)
}

function lastList(server: OpsServer): string {
  const all = lists(server)
  const last = all[all.length - 1]
  const search = new URLSearchParams(last)
  search.delete('limit')
  search.delete('offset')
  return search.toString()
}

async function panel(): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByRole('region', { name: 'Dates' })
  return dialog
}

function jobOn(server: OpsServer, jobId: string) {
  const job = server.jobs.find((one) => one.id === jobId)
  if (!job) throw new Error(`No job ${jobId}`)
  return job
}

describe('the list', () => {
  it('shows every job with its state in words, and money as dollars', async () => {
    opsServer()
    renderJobs()
    const list = await jobsList()
    expect(screen.getByRole('heading', { level: 1, name: 'Jobs' })).toBeInTheDocument()
    expect(names(list)).toEqual([
      'Sample Logistics Pty Ltd',
      'Northwind',
      'Eastwind Sample Group',
      'Southwind Sample Co',
    ])

    const late = rowOf(list, LOGISTICS_ID)
    expect(within(late).getByText('Late 5 days')).toHaveAttribute('data-mark', 'late')
    expect(within(late).getByText('Over budget')).toHaveAttribute('data-mark', 'over-budget')
    // Whole cents, never rounded.
    expect(within(late).getByText('A$420,000.50')).toBeInTheDocument()
    expect(within(late).getByText('of A$400,000')).toBeInTheDocument()
    expect(within(late).getByText('2 Dec')).toBeInTheDocument()
    expect(within(late).getByText('35% done')).toBeInTheDocument()

    const fine = rowOf(list, NORTHWIND_ID)
    expect(within(fine).getByText('On time')).toBeInTheDocument()
    expect(within(fine).queryByText('Over budget')).toBeNull()
    expect(within(fine).getByText('1 waiting')).toBeInTheDocument()
    expect(within(fine).getByText('A$12,000')).toBeInTheDocument()
    expect(within(fine).getByText('Jo Sample')).toBeInTheDocument()

    const fresh = rowOf(list, EASTWIND_ID)
    expect(within(fresh).getByText('Nobody yet')).toBeInTheDocument()
    expect(within(fresh).getByText('No date yet')).toBeInTheDocument()
    expect(within(fresh).getByText('No budget yet')).toBeInTheDocument()
    expect(within(fresh).getByText('No site address yet')).toBeInTheDocument()
    expect(within(fresh).getByText('None waiting')).toBeInTheDocument()

    expect(within(rowOf(list, SOUTHWIND_ID)).getByText('Handed over')).toBeInTheDocument()
    expect(screen.getByText('Showing 1 to 4 of 4')).toBeInTheDocument()
  })

  it('says what needs someone this week, each a link to its job', async () => {
    opsServer()
    renderJobs()
    await jobsList()
    const week = screen.getByRole('region', { name: 'This week' })
    expect(within(week).getByText('7 Dec to 13 Dec')).toBeInTheDocument()
    const due = within(week).getByRole('region', { name: 'Handovers due' })
    expect(within(due).getByRole('link', { name: /Northwind/ })).toHaveAttribute(
      'href',
      `/ops/jobs?job=${NORTHWIND_ID}`,
    )
    const late = within(week).getByRole('region', { name: 'Late jobs' })
    expect(within(late).getByRole('link', { name: /Sample Logistics Pty Ltd/ })).toBeInTheDocument()
    const waiting = within(week).getByRole('region', { name: 'Variations waiting' })
    expect(within(waiting).getByText('Waiting 14 days')).toBeInTheDocument()
  })

  it('keeps the list when only the week box fails, and says so', async () => {
    opsServer({ failWeek: true })
    renderJobs()
    await jobsList()
    expect(
      screen.getByText("This week's list couldn't be loaded. The jobs below are complete."),
    ).toBeInTheDocument()
  })

  it('opens a job with J and Enter, and Back closes it', async () => {
    opsServer()
    const { user, router } = renderJobs()
    const list = await jobsList()
    await user.keyboard('j')
    expect(rowOf(list, LOGISTICS_ID)).toHaveAttribute('data-state', 'selected')
    await user.keyboard('j')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(router.state.location.search).toBe(`?job=${NORTHWIND_ID}`)
    })
    const dialog = await panel()
    expect(within(dialog).getByRole('heading', { name: 'Northwind' })).toBeInTheDocument()
    await act(async () => {
      await router.navigate(-1)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(router.state.location.search).toBe('')
  })

  it('Escape closes the job, and the focus goes back to its row', async () => {
    opsServer()
    const { user, router } = renderJobs()
    const list = await jobsList()
    await user.keyboard('jj{Enter}')
    await panel()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(router.state.location.search).toBe('')
    // The address has lost `?job=` by now: the row is still found.
    await waitFor(() => {
      expect(
        within(rowOf(list, NORTHWIND_ID)).getByRole('link', { name: 'Northwind' }),
      ).toHaveFocus()
    })
  })
})

describe('filters in the address', () => {
  it('asks the server for what a report link carries, and shows it picked', async () => {
    const server = opsServer()
    renderJobs('/ops/jobs?open=true&late=true')
    const list = await jobsList()
    expect(lastList(server)).toBe('open=true&late=true')
    expect(names(list)).toEqual(['Sample Logistics Pty Ltd'])
    expect(screen.getByRole('radio', { name: 'Open' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Late' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'On time' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('writes a picked filter to the address, and lets Late and On time swap', async () => {
    const server = opsServer()
    const { user, router } = renderJobs()
    await jobsList()
    await user.click(screen.getByRole('button', { name: 'Late' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?late=true')
    })
    await user.click(screen.getByRole('button', { name: 'On time' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?late=false')
    })
    await user.click(screen.getByRole('button', { name: 'Over budget' }))
    await waitFor(() => {
      expect(lastList(server)).toBe('late=false&over_budget=true')
    })
    await user.click(screen.getByRole('radio', { name: 'Done' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?open=false&late=false&over_budget=true')
    })
  })

  it('searches 250ms after the last key', async () => {
    const server = opsServer()
    const { user, router } = renderJobs()
    await jobsList()
    await user.type(
      screen.getByRole('searchbox', { name: 'Search jobs by client, site or deal' }),
      'north',
    )
    await waitFor(() => {
      expect(router.state.location.search).toBe('?q=north')
    })
    await waitFor(async () => {
      expect(names(await jobsList())).toEqual(['Northwind'])
    })
    // One request for the whole word, not one a key.
    expect(lists(server).filter((search) => search.has('q'))).toHaveLength(1)
  })

  it('makes the Project manager and Order filters 44px tall on a touch screen', async () => {
    opsServer()
    renderJobs()
    await jobsList()
    // 32px with a mouse; 44px where a finger taps, not the small pick list's own 40px.
    for (const name of ['Project manager', 'Order']) {
      const filter = screen.getByRole('combobox', { name })
      expect(filter).toHaveClass('touch:data-[size=sm]:h-11')
      expect(filter).not.toHaveClass('touch:data-[size=sm]:h-10')
    }
  })

  it('names a filter that has no control, with a way out', async () => {
    const server = opsServer()
    const { user, router } = renderJobs('/ops/jobs?handover_from=2026-12-01&handover_to=2026-12-31')
    const list = await jobsList()
    expect(lastList(server)).toBe('handover_from=2026-12-01&handover_to=2026-12-31')
    expect(names(list)).toEqual(['Sample Logistics Pty Ltd', 'Northwind'])
    expect(
      screen.getByText('Only jobs with a handover from 1 Dec 2026 to 31 Dec 2026.', {
        exact: false,
      }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show all jobs' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
  })

  it('ignores a bad link instead of asking the server for it', async () => {
    const server = opsServer()
    renderJobs('/ops/jobs?stage=painting&late=maybe&sort=oldest&manager_id=jo')
    await jobsList()
    expect(lastList(server)).toBe('')
  })

  it('goes to the last page when the address is past it', async () => {
    opsServer()
    const { router } = renderJobs('/ops/jobs?page=9')
    const list = await jobsList()
    expect(names(list)).toHaveLength(4)
    expect(router.state.location.search).toBe('')
  })
})

describe('each state', () => {
  it('shows the still shape while the jobs load, then the jobs', async () => {
    const server = opsServer({ hold: true })
    renderJobs()
    expect(await screen.findByRole('status')).toHaveTextContent('Loading the jobs.')
    expect(screen.queryByRole('list', { name: 'Jobs' })).toBeNull()
    await waitFor(() => {
      expect(server.release).not.toBeNull()
    })
    server.hold = false
    server.release?.()
    await jobsList()
    expect(screen.queryByText('Loading the jobs.')).toBeNull()
  })

  it('says there are no jobs yet, and how one gets in', async () => {
    opsServer({ jobs: [] })
    const { user, router } = renderJobs()
    expect(await screen.findByRole('heading', { name: 'No jobs yet.' })).toBeInTheDocument()
    expect(screen.getByText(/A job starts when its deal is won/)).toBeInTheDocument()
    expect(
      screen.getByText('Nothing is due in the next 7 days, no job is late and no variation waits.'),
    ).toBeInTheDocument()
    const empty = screen.getByRole('heading', { name: 'No jobs yet.' }).closest('section')
    await user.click(within(empty as HTMLElement).getByRole('button', { name: 'Add a job' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?add=1')
    })
    expect(await screen.findByRole('dialog', { name: 'Add a job' })).toBeInTheDocument()
  })

  it('says no jobs match a filter, and Clear filters brings them back', async () => {
    opsServer()
    const { user, router } = renderJobs('/ops/jobs?q=zzz&sort=client')
    expect(await screen.findByRole('heading', { name: 'No jobs match.' })).toBeInTheDocument()
    const empty = screen.getByRole('heading', { name: 'No jobs match.' }).closest('section')
    await user.click(within(empty as HTMLElement).getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => {
      // The order isn't a filter: it stays.
      expect(router.state.location.search).toBe('?sort=client')
    })
    expect(names(await jobsList())).toHaveLength(4)
  })

  it('says the jobs could not be loaded, and Try again loads them', async () => {
    opsServer({ failList: 1 })
    const { user } = renderJobs()
    expect(await screen.findByText("The jobs couldn't be loaded.")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(names(await jobsList())).toHaveLength(4)
  })

  it('is not open to someone without the Ops tick, and asks nothing', async () => {
    const server = opsServer({ signIn: 'no_tick' })
    renderJobs()
    expect(await screen.findByRole('heading', { name: 'Not open to you' })).toBeInTheDocument()
    expect(server.sent.filter((one) => one.path.startsWith('/api/v1/ops'))).toHaveLength(0)
  })
})

describe("a job's panel", () => {
  it('shows the job: its state, dates, money, variations, details and history', async () => {
    opsServer()
    renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    expect(within(dialog).getByRole('heading', { name: 'Northwind' })).toBeInTheDocument()
    const dates = within(dialog).getByRole('region', { name: 'Dates' })
    expect(within(dates).getAllByText('10 Dec 2026')).toHaveLength(2)
    expect(within(dates).getByText('5 Oct 2026')).toBeInTheDocument()
    const money = within(dialog).getByRole('region', { name: 'Money' })
    expect(within(money).getByText('A$1,250,000')).toBeInTheDocument()
    expect(within(money).getByText('A$1,000,000')).toBeInTheDocument()
    expect(within(money).getByText('80% of the budget')).toBeInTheDocument()
    expect(within(money).getByText('60% done')).toBeInTheDocument()
    const variations = within(dialog).getByRole('region', { name: 'Variations' })
    expect(within(variations).getByText('Extra meeting room on level 4')).toBeInTheDocument()
    expect(within(variations).getByText('Waiting 14 days')).toBeInTheDocument()
    const details = within(dialog).getByRole('region', { name: 'Details' })
    expect(within(details).getByText('Northwind fit-out')).toBeInTheDocument()
    expect(within(details).getByText('Client wants the boardroom first.')).toBeInTheDocument()
    const history = within(dialog).getByRole('region', { name: 'History' })
    expect(within(history).getByText('Stage: Ordering to On site')).toBeInTheDocument()
    expect(within(history).getByText('From a won deal')).toBeInTheDocument()
  })

  it('moves to the next stage with the version, and Undo moves it back', async () => {
    const server = opsServer()
    const { user, queryClient } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    queryClient.setQueryData(queryKeys.today.items(), {})
    await user.click(within(dialog).getByRole('button', { name: 'Move to Handover' }))
    expect(await screen.findByText('Moved to Handover.')).toBeInTheDocument()
    const moves = sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/stage`)
    expect(moves.map((one) => one.body)).toEqual([{ version: 3, stage: 'handover' }])
    expect(await within(dialog).findByRole('button', { name: 'Move to Done' })).toBeInTheDocument()
    // Today's items are asked again: a move can clear one.
    expect(queryClient.getQueryState(queryKeys.today.items())?.isInvalidated).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Undone.')).toBeInTheDocument()
    expect(sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/stage`)[1]?.body).toEqual({
      version: 4,
      stage: 'on_site',
    })
    expect(jobOn(server, NORTHWIND_ID).stage).toBe('on_site')
    expect(
      await within(dialog).findByRole('button', { name: 'Move to Handover' }),
    ).toBeInTheDocument()
  })

  it('asks the handed-over day before Done, and Undo puts the work done back', async () => {
    const server = opsServer({ jobs: [{ ...NORTHWIND, stage: 'handover', version: 5 }] })
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Move to Done' }))
    const form = within(dialog).getByRole('form', { name: 'Move to Done' })
    const day = within(form).getByLabelText('Handed over on')
    expect(day).toHaveValue(TODAY)
    expect(day).toHaveAttribute('max', TODAY)
    expect(sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/stage`)).toHaveLength(0)

    // A day after today is refused here, before anything is sent.
    await user.clear(day)
    await user.type(day, '2026-12-25')
    await user.click(within(form).getByRole('button', { name: 'Move to Done' }))
    expect(await within(form).findByText("This day can't be after today.")).toBeInTheDocument()
    expect(sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/stage`)).toHaveLength(0)

    await user.clear(day)
    await user.type(day, '2026-12-04')
    await user.click(within(form).getByRole('button', { name: 'Move to Done' }))
    expect(await screen.findByText('Moved to Done.')).toBeInTheDocument()
    expect(sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/stage`)[0]?.body).toEqual({
      version: 5,
      stage: 'done',
      handed_over_on: '2026-12-04',
    })
    expect(jobOn(server, NORTHWIND_ID).percent_done).toBe(100)

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Undone.')).toBeInTheDocument()
    expect(jobOn(server, NORTHWIND_ID)).toMatchObject({
      stage: 'handover',
      percent_done: 60,
      handed_over_on: null,
    })
    expect(sentTo(server, 'PATCH', `${JOBS_API}/${NORTHWIND_ID}`)[0]?.body).toEqual({
      version: 7,
      percent_done: 60,
    })
  })

  it('says in plain words that someone else changed the job, and shows the newest', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    // Someone else moves it on while this panel is open.
    server.jobs = server.jobs.map((job) =>
      job.id === NORTHWIND_ID
        ? { ...job, stage: 'handover', stage_label: 'Handover', version: 4 }
        : job,
    )
    await user.click(within(dialog).getByRole('button', { name: 'Move to Handover' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this job')
    expect(alert).toHaveTextContent(
      'Your change was not saved. The job now shows their change. Check it, then make yours again.',
    )
    // The old version went once, was refused, and nothing was sent again.
    expect(
      sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/stage`).map((one) => one.body),
    ).toEqual([{ version: 3, stage: 'handover' }])
    expect(screen.queryByText('Moved to Handover.')).toBeNull()
    // The panel now shows their change, and the next move carries the new version.
    expect(await within(dialog).findByRole('button', { name: 'Move to Done' })).toBeInTheDocument()
    await user.click(within(alert).getByRole('button', { name: 'Got it' }))
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  it('says the same when a save from a form meets a newer job, and closes the form', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Edit money' }))
    const form = within(dialog).getByRole('form', { name: 'Edit money' })
    await user.clear(within(form).getByLabelText('Spent so far'))
    await user.type(within(form).getByLabelText('Spent so far'), '1,100,000')
    server.jobs = server.jobs.map((job) =>
      job.id === NORTHWIND_ID ? { ...job, spent_cents: 105_000_000, version: 4 } : job,
    )
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Someone else changed this job',
    )
    expect(within(dialog).queryByRole('form', { name: 'Edit money' })).toBeNull()
    expect(await within(dialog).findByText('A$1,050,000')).toBeInTheDocument()
    expect(jobOn(server, NORTHWIND_ID).spent_cents).toBe(105_000_000)
  })

  it('saves only what changed, as whole cents, with the version', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Edit money' }))
    const form = within(dialog).getByRole('form', { name: 'Edit money' })
    const budget = within(form).getByLabelText('Budget')
    expect(budget).toHaveValue('1,250,000')
    expect(within(form).getByLabelText('Spent so far')).toHaveValue('1,000,000')
    await user.clear(budget)
    await user.type(budget, '$1.3m')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(sentTo(server, 'PATCH', `${JOBS_API}/${NORTHWIND_ID}`)).toHaveLength(1)
    })
    expect(sentTo(server, 'PATCH', `${JOBS_API}/${NORTHWIND_ID}`)[0]?.body).toEqual({
      budget_cents: 130_000_000,
      version: 3,
    })
    expect(await within(dialog).findByText('A$1,300,000')).toBeInTheDocument()
    expect(within(dialog).queryByRole('form', { name: 'Edit money' })).toBeNull()
  })

  it('sends nothing when nothing changed, or when an amount cannot be read', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Edit money' }))
    let form = within(dialog).getByRole('form', { name: 'Edit money' })
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(within(dialog).queryByRole('form', { name: 'Edit money' })).toBeNull()
    })

    await user.click(within(dialog).getByRole('button', { name: 'Edit money' }))
    form = within(dialog).getByRole('form', { name: 'Edit money' })
    const budget = within(form).getByLabelText('Budget')
    await user.clear(budget)
    await user.type(budget, 'lots')
    const done = within(form).getByLabelText('Work done')
    await user.clear(done)
    await user.type(done, '140')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      await within(form).findByText('Type an amount in dollars, like 1,250,000 or 1.25m.'),
    ).toBeInTheDocument()
    expect(within(form).getByText('Type a whole number from 0 to 100.')).toBeInTheDocument()
    expect(budget).toHaveAttribute('aria-invalid', 'true')
    expect(sentTo(server, 'PATCH', `${JOBS_API}/${NORTHWIND_ID}`)).toHaveLength(0)
  })

  it("shows the server's own words under the field they are about", async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Edit dates' }))
    const form = within(dialog).getByRole('form', { name: 'Edit dates' })
    const agreed = within(form).getByLabelText('Agreed handover')
    await user.clear(agreed)
    await user.type(agreed, '2026-09-01')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      await within(form).findByText("The agreed handover can't be before the start date."),
    ).toBeInTheDocument()
    expect(sentTo(server, 'PATCH', `${JOBS_API}/${NORTHWIND_ID}`)[0]?.body).toEqual({
      agreed_handover: '2026-09-01',
      version: 3,
    })
    expect(agreed).toHaveAttribute('aria-invalid', 'true')
  })

  it('changes the project manager, the site and the note in one save', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Edit details' }))
    const form = within(dialog).getByRole('form', { name: 'Edit details' })
    // HubSpot's company keeps HubSpot's name.
    expect(within(form).queryByLabelText("Client's name")).toBeNull()
    await user.click(within(form).getByRole('combobox', { name: 'Project manager' }))
    await user.click(await screen.findByRole('option', { name: PAT.name }))
    const site = within(form).getByLabelText('Site address')
    await user.clear(site)
    await user.type(site, 'Level 5, 12 Sample Street')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(sentTo(server, 'PATCH', `${JOBS_API}/${NORTHWIND_ID}`)[0]?.body).toEqual({
        manager_id: PAT.id,
        site_address: 'Level 5, 12 Sample Street',
        version: 3,
      })
    })
    expect(jobOn(server, NORTHWIND_ID).manager).toEqual(PAT)
  })

  it('decides a variation in one click, and can take it back', async () => {
    const server = opsServer()
    const { user, queryClient } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    queryClient.setQueryData(queryKeys.today.items(), {})
    const decide = `${JOBS_API}/${NORTHWIND_ID}/variations/${VARIATION_ID}/decide`
    await user.click(
      within(dialog).getByRole('button', { name: 'Approved: Extra meeting room on level 4' }),
    )
    expect(await screen.findByText('Variation approved.')).toBeInTheDocument()
    expect(sentTo(server, 'POST', decide)[0]?.body).toEqual({ version: 3, status: 'approved' })
    expect(queryClient.getQueryState(queryKeys.today.items())?.isInvalidated).toBe(true)
    // The approved amount joins the budget.
    const money = within(dialog).getByRole('region', { name: 'Money' })
    expect(await within(money).findByText('A$1,262,000')).toBeInTheDocument()

    await user.click(
      await within(dialog).findByRole('button', {
        name: 'Back to waiting: Extra meeting room on level 4',
      }),
    )
    // The decision raised the job's version, and the next change carries the new one.
    await waitFor(() => {
      expect(sentTo(server, 'POST', decide)[1]?.body).toEqual({ version: 4, status: 'waiting' })
    })
    await waitFor(() => {
      expect(jobOn(server, NORTHWIND_ID).version).toBe(5)
    })
  })

  it('saves no decision made from an old copy, says so, and shows the newest', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    const decide = `${JOBS_API}/${NORTHWIND_ID}/variations/${VARIATION_ID}/decide`
    // Someone else saves a change to the job while this panel is open.
    server.jobs = server.jobs.map((job) =>
      job.id === NORTHWIND_ID ? { ...job, spent_cents: 105_000_000, version: 4 } : job,
    )
    await user.click(
      within(dialog).getByRole('button', { name: 'Approved: Extra meeting room on level 4' }),
    )
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this job')
    expect(alert).toHaveTextContent(
      'Your change was not saved. The job now shows their change. Check it, then make yours again.',
    )
    // The old version went once, was refused, and nothing was decided.
    expect(sentTo(server, 'POST', decide).map((one) => one.body)).toEqual([
      { version: 3, status: 'approved' },
    ])
    expect(screen.queryByText('Variation approved.')).toBeNull()
    expect(jobOn(server, NORTHWIND_ID).variations[0]?.status).toBe('waiting')
    // The panel shows their change, and the same click now carries the new version.
    expect(await within(dialog).findByText('A$1,050,000')).toBeInTheDocument()
    await user.click(
      within(dialog).getByRole('button', { name: 'Approved: Extra meeting room on level 4' }),
    )
    expect(await screen.findByText('Variation approved.')).toBeInTheDocument()
    expect(sentTo(server, 'POST', decide)[1]?.body).toEqual({ version: 4, status: 'approved' })
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  it('changes a variation: only what changed, with the job’s version', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    const one = `${JOBS_API}/${NORTHWIND_ID}/variations/${VARIATION_ID}`
    await user.click(
      within(dialog).getByRole('button', { name: 'Edit: Extra meeting room on level 4' }),
    )
    let form = within(dialog).getByRole('form', { name: 'Edit the variation' })
    // Nothing changed: nothing is sent, and the form closes.
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(within(dialog).queryByRole('form', { name: 'Edit the variation' })).toBeNull()
    })
    expect(sentTo(server, 'PATCH', one)).toHaveLength(0)

    await user.click(
      within(dialog).getByRole('button', { name: 'Edit: Extra meeting room on level 4' }),
    )
    form = within(dialog).getByRole('form', { name: 'Edit the variation' })
    const amount = within(form).getByLabelText('Amount')
    await user.clear(amount)
    await user.type(amount, '15,000')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(sentTo(server, 'PATCH', one).map((sent) => sent.body)).toEqual([
        { amount_cents: 1_500_000, version: 3 },
      ])
    })
    expect(await within(dialog).findByText('A$15,000')).toBeInTheDocument()
    // The version is the job's: it never lands on the variation.
    expect(jobOn(server, NORTHWIND_ID).version).toBe(4)
    expect(jobOn(server, NORTHWIND_ID).variations[0]).not.toHaveProperty('version')
  })

  it('adds a variation, a credit with a minus, sent today unless changed', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Add a variation' }))
    const form = within(dialog).getByRole('form', { name: 'Add a variation' })
    expect(within(form).getByLabelText('Sent to the client on')).toHaveValue(TODAY)
    // Empty: said under each field, and nothing sent.
    await user.click(within(form).getByRole('button', { name: 'Add the variation' }))
    expect(await within(form).findByText('Say what changes.')).toBeInTheDocument()
    expect(within(form).getByText('Type the amount.')).toBeInTheDocument()

    await user.type(within(form).getByLabelText('What changes'), 'Carpet not needed')
    await user.type(within(form).getByLabelText('Amount'), '-5,000')
    await user.click(within(form).getByRole('button', { name: 'Add the variation' }))
    await waitFor(() => {
      expect(
        sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/variations`).map((one) => one.body),
      ).toEqual([
        { version: 3, description: 'Carpet not needed', amount_cents: -500_000, sent_on: TODAY },
      ])
    })
    expect(await within(dialog).findByText('-A$5,000')).toBeInTheDocument()
    expect(within(dialog).getByText('credit')).toBeInTheDocument()
  })

  it('keeps the focus in Variations after a decision, a save and Cancel', async () => {
    opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    const rowOf = (words: string): HTMLElement => {
      const row = within(dialog).getByText(words).closest('li')
      expect(row).not.toBeNull()
      return row as HTMLElement
    }
    // A decision takes the button that was pressed away: its row has the focus, not the page.
    await user.click(
      within(dialog).getByRole('button', { name: 'Approved: Extra meeting room on level 4' }),
    )
    await within(dialog).findByRole('button', {
      name: 'Back to waiting: Extra meeting room on level 4',
    })
    expect(rowOf('Extra meeting room on level 4')).toHaveFocus()

    // A saved edit closes its form: the row again.
    await user.click(
      within(dialog).getByRole('button', { name: 'Edit: Extra meeting room on level 4' }),
    )
    const edit = within(dialog).getByRole('form', { name: 'Edit the variation' })
    const amount = within(edit).getByLabelText('Amount')
    await user.clear(amount)
    await user.type(amount, '15,000')
    await user.click(within(edit).getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(within(dialog).queryByRole('form', { name: 'Edit the variation' })).toBeNull()
    })
    expect(within(rowOf('Extra meeting room on level 4')).getByText('A$15,000')).toBeVisible()
    expect(rowOf('Extra meeting room on level 4')).toHaveFocus()
    // Cancel on an edit: the row. Cancel on a new one: "Add a variation", as no row is its own.
    await user.click(
      within(dialog).getByRole('button', { name: 'Edit: Extra meeting room on level 4' }),
    )
    await user.click(
      within(within(dialog).getByRole('form', { name: 'Edit the variation' })).getByRole('button', {
        name: 'Cancel',
      }),
    )
    expect(rowOf('Extra meeting room on level 4')).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Add a variation' }))
    await user.click(
      within(within(dialog).getByRole('form', { name: 'Add a variation' })).getByRole('button', {
        name: 'Cancel',
      }),
    )
    expect(within(dialog).getByRole('button', { name: 'Add a variation' })).toHaveFocus()

    // A new variation: its own new row.
    await user.click(within(dialog).getByRole('button', { name: 'Add a variation' }))
    const add = within(dialog).getByRole('form', { name: 'Add a variation' })
    await user.type(within(add).getByLabelText('What changes'), 'Carpet not needed')
    await user.type(within(add).getByLabelText('Amount'), '-5,000')
    await user.click(within(add).getByRole('button', { name: 'Add the variation' }))
    expect(await within(dialog).findByText('-A$5,000')).toBeInTheDocument()
    await waitFor(() => {
      expect(rowOf('Carpet not needed')).toHaveFocus()
    })
    // A row takes the focus only this way: Tab never stops on it.
    expect(rowOf('Carpet not needed')).toHaveAttribute('tabindex', '-1')
  })

  it('adds no variation from an old copy: the form closes, and the panel says why', async () => {
    const server = opsServer()
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Add a variation' }))
    const form = within(dialog).getByRole('form', { name: 'Add a variation' })
    await user.type(within(form).getByLabelText('What changes'), 'Carpet not needed')
    await user.type(within(form).getByLabelText('Amount'), '-5,000')
    server.jobs = server.jobs.map((job) =>
      job.id === NORTHWIND_ID ? { ...job, spent_cents: 105_000_000, version: 4 } : job,
    )
    await user.click(within(form).getByRole('button', { name: 'Add the variation' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Someone else changed this job',
    )
    expect(within(dialog).queryByRole('form', { name: 'Add a variation' })).toBeNull()
    expect(sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/variations`)).toHaveLength(1)
    // Nothing was added, so no row is its own: the focus is on "Add a variation".
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Add a variation' })).toHaveFocus()
    })
    expect(jobOn(server, NORTHWIND_ID).variations).toHaveLength(NORTHWIND.variations.length)
    expect(within(dialog).queryByText('-A$5,000')).toBeNull()
    expect(await within(dialog).findByText('A$1,050,000')).toBeInTheDocument()
  })

  it('says a job is gone when its link is old', async () => {
    opsServer()
    renderJobs('/ops/jobs?job=70000000-0000-4000-8000-0000000000ff')
    const dialog = await screen.findByRole('dialog')
    expect(
      await within(dialog).findByRole('heading', { name: "We can't find that job." }),
    ).toBeInTheDocument()
  })

  it('is a sheet from the bottom on a phone, with the same job', async () => {
    asPhone()
    opsServer()
    renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    expect(within(dialog).getByRole('heading', { name: 'Northwind' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Move to Handover' })).toBeInTheDocument()
  })
})

describe('a Viewer', () => {
  it('reads the list and a job, with no way to change either', async () => {
    const server = opsServer({ signIn: 'viewer' })
    renderJobs(`/ops/jobs?job=${NORTHWIND_ID}&add=1`)
    await jobsList()
    expect(screen.queryByRole('button', { name: 'Add a job' })).toBeNull()
    expect(screen.queryByRole('button', { name: "Load the old tool's jobs" })).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Show deleted' })).toBeNull()
    const dialog = await panel()
    expect(
      within(dialog).getByText('You can look at jobs, but not change them.'),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Move to/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /^Edit/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Approved/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Add a variation' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Delete the job' })).toBeNull()
    // The job's facts are all there.
    expect(within(dialog).getByText('Extra meeting room on level 4')).toBeInTheDocument()
    // "Add a job" from a link stays shut.
    expect(screen.queryByRole('dialog', { name: 'Add a job' })).toBeNull()
    expect(server.sent.filter((one) => one.method !== 'GET')).toHaveLength(0)
  })
})

describe('delete and restore', () => {
  it('lets an Admin delete at once, with Undo', async () => {
    const server = opsServer({ signIn: 'admin' })
    const { user, router } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Delete the job' }))
    expect(await screen.findByText('Job deleted.')).toBeInTheDocument()
    // The delete carries the job's version, in the address.
    expect(
      sentTo(server, 'DELETE', `${JOBS_API}/${NORTHWIND_ID}`).map((one) => one.search.toString()),
    ).toEqual(['version=3'])
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    await waitFor(async () => {
      expect(names(await jobsList())).not.toContain('Northwind')
    })
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Job restored.')).toBeInTheDocument()
    // A restore sends no version: nothing else can change a deleted job.
    const restores = sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/restore`)
    expect(restores.map((one) => [one.body, one.search.toString()])).toEqual([[null, '']])
    await waitFor(async () => {
      expect(names(await jobsList())).toContain('Northwind')
    })
  })

  it('deletes no job someone else changed first: it says so, and the job stays', async () => {
    const server = opsServer({ signIn: 'admin' })
    const { user, router } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    server.jobs = server.jobs.map((job) =>
      job.id === NORTHWIND_ID
        ? { ...job, stage: 'handover', stage_label: 'Handover', version: 4 }
        : job,
    )
    await user.click(within(dialog).getByRole('button', { name: 'Delete the job' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this job')
    expect(alert).toHaveTextContent(
      'Your change was not saved. The job now shows their change. Check it, then make yours again.',
    )
    expect(screen.queryByText('Job deleted.')).toBeNull()
    expect(jobOn(server, NORTHWIND_ID).deleted_at).toBeNull()
    // The panel stays open on the job, now with their change.
    expect(router.state.location.search).toBe(`?job=${NORTHWIND_ID}`)
    expect(await within(dialog).findByRole('button', { name: 'Move to Done' })).toBeInTheDocument()
    // Having seen it, a second Delete carries the new version and goes through.
    await user.click(within(dialog).getByRole('button', { name: 'Delete the job' }))
    expect(await screen.findByText('Job deleted.')).toBeInTheDocument()
    expect(
      sentTo(server, 'DELETE', `${JOBS_API}/${NORTHWIND_ID}`).map((one) => one.search.toString()),
    ).toEqual(['version=3', 'version=4'])
    expect(jobOn(server, NORTHWIND_ID).deleted_at).not.toBeNull()
  })

  it('says the same after the "Delete this job?" question, for someone who is not an Admin', async () => {
    const server = opsServer({ signIn: 'staff' })
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Delete the job' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Delete this job?' })
    server.jobs = server.jobs.map((job) =>
      job.id === NORTHWIND_ID ? { ...job, spent_cents: 105_000_000, version: 4 } : job,
    )
    await user.click(within(ask).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed this job')
    expect(screen.queryByText('Job deleted.')).toBeNull()
    expect(jobOn(server, NORTHWIND_ID).deleted_at).toBeNull()
    expect(screen.queryByRole('alertdialog', { name: 'Delete this job?' })).toBeNull()
  })

  it('asks anyone else first, as only an Admin can bring a job back', async () => {
    const server = opsServer({ signIn: 'staff' })
    const { user } = renderJobs(`/ops/jobs?job=${NORTHWIND_ID}`)
    const dialog = await panel()
    await user.click(within(dialog).getByRole('button', { name: 'Delete the job' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Delete this job?' })
    expect(ask).toHaveTextContent('Only an Admin can bring it back.')
    expect(sentTo(server, 'DELETE', `${JOBS_API}/${NORTHWIND_ID}`)).toHaveLength(0)
    await user.click(within(ask).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Job deleted.')).toBeInTheDocument()
    expect(
      sentTo(server, 'DELETE', `${JOBS_API}/${NORTHWIND_ID}`).map((one) => one.search.toString()),
    ).toEqual(['version=3'])
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it("shows an Admin the deleted jobs, each with Restore, and nobody else's address asks", async () => {
    const deleted = { ...NORTHWIND, deleted_at: '2026-12-01T00:00:00Z' }
    const server = opsServer({ signIn: 'admin', jobs: [deleted, ...JOBS.slice(2)] })
    const { user, router } = renderJobs()
    const list = await jobsList()
    expect(names(list)).not.toContain('Northwind')
    await user.click(screen.getByRole('switch', { name: 'Show deleted' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('?include_deleted=true')
    })
    await waitFor(async () => {
      expect(names(await jobsList())).toContain('Northwind')
    })
    expect(lastList(server)).toBe('include_deleted=true')
    const row = rowOf(await jobsList(), NORTHWIND_ID)
    expect(within(row).getByText('Deleted')).toBeInTheDocument()
    await user.click(within(row).getByRole('link', { name: 'Northwind' }))
    const dialog = await panel()
    expect(
      within(dialog).getByText('This job is deleted. It shows in no list, report or Today.'),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Move to/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /^Edit/ })).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Restore the job' }))
    expect(await screen.findByText('Job restored.')).toBeInTheDocument()
    expect(sentTo(server, 'POST', `${JOBS_API}/${NORTHWIND_ID}/restore`)).toHaveLength(1)
    expect(
      await within(dialog).findByRole('button', { name: 'Move to Handover' }),
    ).toBeInTheDocument()
  })

  it('never asks for deleted jobs for someone who is not an Admin', async () => {
    const server = opsServer({ signIn: 'staff' })
    renderJobs('/ops/jobs?include_deleted=true')
    await jobsList()
    expect(screen.queryByRole('switch', { name: 'Show deleted' })).toBeNull()
    expect(lists(server).some((search) => search.has('include_deleted'))).toBe(false)
  })
})

describe('Add a job', () => {
  it('has a test server that follows the backend on a Done job and a budget of A$0', async () => {
    opsServer()
    const { data } = await api.POST('/ops/jobs', {
      body: {
        client_name: 'Sample Dental',
        site_address: '',
        stage: 'done',
        budget_cents: 0,
        spent_cents: 500,
        percent_done: 40,
        note: '',
      },
    })
    // Added as Done: all the work done and handed over today, as a move to Done makes a job.
    expect(data).toMatchObject({ stage: 'done', percent_done: 100, handed_over_on: TODAY })
    // A$0 is no budget, as an empty one: never over, whatever is spent.
    expect(data).toMatchObject({ over_budget: false, budget_with_variations_cents: null })
  })

  it('ties the job to the HubSpot company picked, then opens its panel', async () => {
    const server = opsServer()
    const { user, router } = renderJobs('/ops/jobs?add=1')
    const dialog = await screen.findByRole('dialog', { name: 'Add a job' })
    await user.type(within(dialog).getByLabelText('Client'), 'North')
    const matches = await within(dialog).findByRole('list', { name: 'Companies in HubSpot' })
    await user.click(within(matches).getByRole('button', { name: /^Northwind\s*Melbourne$/ }))
    expect(within(dialog).getByText('Melbourne. From HubSpot')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Budget'), '250k')
    await user.click(within(dialog).getByRole('button', { name: 'Add the job' }))
    expect(await screen.findByText('Job added.')).toBeInTheDocument()
    const added = sentTo(server, 'POST', JOBS_API)
    expect(added).toHaveLength(1)
    expect(added[0]?.body).toEqual({
      hubspot_company_id: '9001',
      site_address: '',
      stage: 'design_approvals',
      manager_id: null,
      start_on: null,
      agreed_handover: null,
      expected_handover: null,
      budget_cents: 25_000_000,
      spent_cents: 0,
      percent_done: 0,
      note: '',
    })
    await waitFor(() => {
      expect(router.state.location.search).toMatch(/^\?job=70000000-/)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Add a job' })).toBeNull()
    })
  })

  it('keeps a typed name when no company is picked, and needs a client', async () => {
    const server = opsServer()
    const { user } = renderJobs('/ops/jobs?add=1')
    const dialog = await screen.findByRole('dialog', { name: 'Add a job' })
    await user.click(within(dialog).getByRole('button', { name: 'Add the job' }))
    expect(
      await within(dialog).findByText("Pick the client, or type the client's name."),
    ).toBeInTheDocument()
    expect(sentTo(server, 'POST', JOBS_API)).toHaveLength(0)

    await user.type(within(dialog).getByLabelText('Client'), 'Westwind Sample Ltd')
    expect(
      await within(dialog).findByText(/No company in HubSpot has that name/),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add the job' }))
    await waitFor(() => {
      expect(sentTo(server, 'POST', JOBS_API)).toHaveLength(1)
    })
    expect(sentTo(server, 'POST', JOBS_API)[0]?.body).toMatchObject({
      client_name: 'Westwind Sample Ltd',
    })
    expect(sentTo(server, 'POST', JOBS_API)[0]?.body).not.toHaveProperty('hubspot_company_id')
  })
})

describe("the old tool's file", () => {
  function csv(name = 'jobs.csv', size = 40): File {
    return new File(['x'.repeat(size)], name, { type: 'text/csv' })
  }

  async function openDialog(user: ReturnType<typeof renderJobs>['user']): Promise<HTMLElement> {
    await jobsList()
    await user.click(screen.getByRole('button', { name: "Load the old tool's jobs" }))
    return screen.findByRole('dialog', { name: "Load the old tool's jobs" })
  }

  it('shows what the file would do before anything loads, then loads it', async () => {
    const server = opsServer()
    const { user } = renderJobs()
    const dialog = await openDialog(user)
    await user.upload(within(dialog).getByLabelText('The CSV file'), csv())
    expect(
      await within(dialog).findByText(
        "The file has 4 rows. 2 rows would load as new jobs. 1 is loaded already. 1 can't be read.",
      ),
    ).toBeInTheDocument()
    expect(sentTo(server, 'POST', `${JOBS_API}/csv/preview`)[0]?.form).toEqual({
      file: true,
      columns: null,
    })
    expect(sentTo(server, 'POST', `${JOBS_API}/csv/load`)).toHaveLength(0)
    // The guessed columns, each one changeable.
    expect(
      within(dialog).getByText('We matched the columns by their names. Check them.'),
    ).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'Client' })).toHaveTextContent('Customer')
    expect(within(dialog).getByRole('combobox', { name: 'Start' })).toHaveTextContent(
      'Not in the file',
    )
    // What each row would do, and the rows that can't be read.
    const sample = within(dialog).getByRole('table')
    expect(
      within(sample).getByRole('row', { name: /Westwind Sample Ltd.*New/ }),
    ).toBeInTheDocument()
    expect(
      within(sample).getByRole('row', { name: /Eastwind Sample Group.*Already loaded/ }),
    ).toBeInTheDocument()
    expect(within(dialog).getByText("The budget isn't an amount: 'lots'.")).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Load 2 jobs' }))
    expect(
      await screen.findByText("2 jobs loaded. 1 was there already. 1 row couldn't be read."),
    ).toBeInTheDocument()
    const loads = sentTo(server, 'POST', `${JOBS_API}/csv/load`)
    expect(loads).toHaveLength(1)
    expect(loads[0]?.form).toEqual({ file: true, columns: csvPreview().columns })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: "Load the old tool's jobs" })).toBeNull()
    })
  })

  it('needs "Check again" after a column changes, so what loads is what was shown', async () => {
    const server = opsServer()
    const { user } = renderJobs()
    const dialog = await openDialog(user)
    await user.upload(within(dialog).getByLabelText('The CSV file'), csv())
    await within(dialog).findByRole('button', { name: 'Load 2 jobs' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Site address' }))
    await user.click(await screen.findByRole('option', { name: 'Not in the file' }))
    expect(within(dialog).queryByRole('button', { name: /^Load \d/ })).toBeNull()
    expect(
      within(dialog).getByText(
        'You changed a column. Check the file again to see what it would load.',
      ),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Check again' }))
    await within(dialog).findByRole('button', { name: 'Load 2 jobs' })
    const { site: _site, ...rest } = csvPreview().columns
    expect(sentTo(server, 'POST', `${JOBS_API}/csv/preview`)[1]?.form).toEqual({
      file: true,
      columns: rest,
    })
  })

  it('refuses a file that is not a CSV, or is too big, before anything is sent', async () => {
    const server = opsServer()
    const { user } = renderJobs()
    const dialog = await openDialog(user)
    const input = within(dialog).getByLabelText('The CSV file')
    await user.upload(input, csv('big.csv', 2 * 1024 * 1024 + 1))
    expect(
      await within(dialog).findByText(
        'That file is bigger than 2 MB. Export fewer jobs, or split the file.',
      ),
    ).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    // Picked past the box's own filter, as a drag and drop can.
    fireEvent.change(input, { target: { files: [new File(['x'], 'jobs.xlsx')] } })
    expect(
      await within(dialog).findByText(
        'That is not a CSV file. Export the jobs as CSV, then pick that file.',
      ),
    ).toBeInTheDocument()
    expect(server.sent.filter((one) => one.method === 'POST')).toHaveLength(0)
  })

  it("shows the server's words for a file it can't read, with a way to pick another", async () => {
    opsServer({ preview: BAD_FILE })
    const { user } = renderJobs()
    const dialog = await openDialog(user)
    await user.upload(within(dialog).getByLabelText('The CSV file'), csv())
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent("This file can't be read")
    expect(alert).toHaveTextContent('Save the jobs as a CSV file (comma separated)')
    expect(within(dialog).queryByRole('button', { name: /^Load \d/ })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Pick another file' })).toBeInTheDocument()
  })

  it('says there is nothing new when the same file comes again', async () => {
    opsServer({ preview: csvPreview({ ready: 0, already_loaded: 3 }) })
    const { user } = renderJobs()
    const dialog = await openDialog(user)
    await user.upload(within(dialog).getByLabelText('The CSV file'), csv())
    expect(
      await within(dialog).findByText('There is nothing new to load from this file.'),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /^Load \d/ })).toBeNull()
  })
})

describe('the form a file goes in', () => {
  it('carries the file under its own name, and the columns only when some are picked', () => {
    const file = new File(['Customer\nNorthwind'], 'jobs.csv', { type: 'text/csv' })
    const plain = jobCsvForm(file, null)
    expect((plain.get('file') as File).name).toBe('jobs.csv')
    expect(plain.has('columns')).toBe(false)
    const picked = jobCsvForm(file, { client: 'Customer' })
    expect(picked.get('columns')).toBe('{"client":"Customer"}')
  })

  it('checks a file before it is sent', () => {
    expect(fileProblem({ name: 'jobs.CSV', size: MAX_BYTES })).toBeNull()
    expect(fileProblem({ name: 'jobs.csv', size: MAX_BYTES + 1 })).toMatch(/bigger than 2 MB/)
    expect(fileProblem({ name: 'jobs.xlsx', size: 10 })).toMatch(/not a CSV file/)
  })
})

describe('who the fixtures are', () => {
  it('uses made-up people only', () => {
    expect([JO.name, PAT.name]).toEqual(['Jo Sample', 'Pat Sample'])
  })
})
