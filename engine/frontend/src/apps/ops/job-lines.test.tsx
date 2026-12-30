/**
 * Ops' jobs on a deal's page and a company's page (PLAN-V35 T4-4, `job-lines.tsx`), against a
 * small fake server: the line in the server's words, as a link to the job; and nothing at all
 * when the server says `can_see: false`, when there are no jobs, while it is on its way, and for
 * someone without the Ops tick, who isn't even asked for. A read that fails shows nothing on a
 * deal's page; a company's page says so, with "Try again" (PLAN-V40 T4-5). Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { JobLine, JobLines } from '@/api/hooks/ops'
import { renderWithProviders } from '@/test/render'
import { DealJobLine, JobLineList, JobLinesFailed } from './job-lines'
import { useCompanyJobLines } from './use-job-lines'

const JOB_ID = '3f2b9c1d-0000-4000-8000-000000000001'

function line(changes: Partial<JobLine> = {}): JobLine {
  return {
    id: JOB_ID,
    client_name: 'Northwind',
    site_address: 'Level 3, 1 Sample Street, Melbourne',
    stage: 'on_site',
    stage_label: 'On site',
    done: false,
    handover_day: '2026-12-10',
    late: false,
    days_late: 0,
    over_budget: false,
    status_label: 'On time',
    line: 'On site. Handover due Thu 10 Dec. On time.',
    link: `/ops/jobs?job=${JOB_ID}`,
    ...changes,
  }
}

function lines(jobs: JobLine[], changes: Partial<JobLines> = {}): JobLines {
  return { jobs, total: jobs.length, can_see: true, ...changes }
}

type SignIn = 'off' | 'ops' | 'no_ops'

function me(signIn: SignIn): unknown {
  if (signIn === 'off') return { auth_required: false, user: null, session: null }
  const features = signIn === 'ops' ? ['companies.deals', 'ops.jobs'] : ['companies.deals']
  return {
    auth_required: true,
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'jo@example.test',
      username: 'jo',
      name: 'Jo Sample',
      position: null,
      role: 'staff',
      apps: ['companies', 'ops'],
      features,
      hubspot: 'linked',
    },
    session: null,
    platform_admin_name: 'Al Sample',
  }
}

/** A server that answers who is signed in, and the job lines (or a failure, or never). */
type Answer = JobLines | 'fail' | 'never' | 'refused' | 'not_here'

/**
 * A server that answers who is signed in, and the job lines (or a failure, a refusal, a 404, or
 * never). `answers.now` can change between two reads.
 */
function server(answer: Answer, signIn: SignIn = 'ops') {
  const asked: string[] = []
  const answers = { now: answer }
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname.replace('/api/v1', '')
      asked.push(path)
      if (path === '/auth/me') return Promise.resolve(Response.json(me(signIn)))
      if (path.startsWith('/client-jobs/')) {
        const { now } = answers
        if (now === 'never') return new Promise<Response>(() => undefined)
        if (now === 'fail') {
          return Promise.resolve(
            Response.json({ title: 'Something went wrong', status: 500 }, { status: 500 }),
          )
        }
        if (now === 'refused') {
          return Promise.resolve(
            Response.json({ title: 'Not allowed', status: 403 }, { status: 403 }),
          )
        }
        if (now === 'not_here') {
          return Promise.resolve(
            Response.json({ title: 'Not found', status: 404 }, { status: 404 }),
          )
        }
        return Promise.resolve(Response.json(now))
      }
      return Promise.resolve(Response.json({ title: 'Not found', status: 404 }, { status: 404 }))
    }),
  )
  return {
    asked,
    answers,
    jobAsks: () => asked.filter((path) => path.startsWith('/client-jobs/')),
  }
}

/** A deal's page, as far as its job goes: the line, between two things that are always there. */
function DealHost({ dealId = '8001' }: { dealId?: string }) {
  return (
    <main>
      <h1>Northwind fit-out</h1>
      <DealJobLine dealId={dealId} />
      <p>The rest of the page</p>
    </main>
  )
}

/**
 * A company's page, as far as its jobs go: the section only while there are jobs, or to say they
 * couldn't be read.
 */
function CompanyHost({ companyId }: { companyId: string | null }) {
  const jobs = useCompanyJobLines(companyId)
  return (
    <main>
      <h1>Northwind</h1>
      {jobs.lines ? (
        <section aria-label="Jobs">
          <JobLineList lines={jobs.lines} companyId={companyId ?? ''} />
        </section>
      ) : jobs.failed ? (
        <section aria-label="Jobs">
          <JobLinesFailed tryingAgain={jobs.tryingAgain} onTryAgain={jobs.tryAgain} />
        </section>
      ) : null}
      <p>The rest of the page</p>
    </main>
  )
}

/** The answer has come and gone: nothing about jobs is on the page. */
async function nothingShown(asks: () => string[], expected: number): Promise<void> {
  await waitFor(() => {
    expect(asks()).toHaveLength(expected)
  })
  // One more turn, so an answer that would draw has drawn.
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(document.querySelector('[data-slot=deal-job-line]')).toBeNull()
  expect(document.querySelector('[data-slot=job-lines]')).toBeNull()
  expect(screen.queryByText(/Job in Ops/)).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Jobs' })).not.toBeInTheDocument()
  expect(screen.getByText('The rest of the page')).toBeInTheDocument()
}

describe('a deal’s job line', () => {
  it('says the job in one line, in the server’s words, and opens it in Ops', async () => {
    const { jobAsks } = server(lines([line()]))
    renderWithProviders(<DealHost />)
    const link = await screen.findByRole('link', {
      name: 'On site. Handover due Thu 10 Dec. On time.',
    })
    expect(link).toHaveAttribute('href', `/ops/jobs?job=${JOB_ID}`)
    const row = link.closest('[data-slot=deal-job-line]')
    expect(row).toHaveTextContent('Job in Ops: On site. Handover due Thu 10 Dec. On time.')
    expect(row?.querySelector('[data-warn]')).toBeNull()
    expect(jobAsks()).toEqual(['/client-jobs/by-deal/8001'])
  })

  it('marks a late or over-budget job with an icon beside its words, never colour alone', async () => {
    server(
      lines([
        line({
          late: true,
          days_late: 2,
          over_budget: true,
          status_label: 'Late',
          line: 'Ordering. Handover due Mon 30 Nov. 2 days late. Over budget.',
        }),
      ]),
    )
    renderWithProviders(<DealHost />)
    const link = await screen.findByRole('link', {
      name: 'Ordering. Handover due Mon 30 Nov. 2 days late. Over budget.',
    })
    expect(
      link.closest('[data-slot=deal-job-line]')?.querySelector('svg[data-warn]'),
    ).not.toBeNull()
  })

  it('shows nothing at all when the server says this person can’t see jobs', async () => {
    // The website thinks they have the tick (Ops was turned off on the server, say).
    const { jobAsks } = server(lines([line()], { can_see: false }))
    renderWithProviders(<DealHost />)
    await nothingShown(jobAsks, 1)
  })

  it('shows nothing at all when the deal has no job', async () => {
    const { jobAsks } = server(lines([]))
    renderWithProviders(<DealHost />)
    await nothingShown(jobAsks, 1)
  })

  it('shows nothing, and no error, when the read fails or hasn’t answered', async () => {
    const failed = server('fail')
    const first = renderWithProviders(<DealHost />)
    await nothingShown(failed.jobAsks, 1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    first.unmount()
    const waiting = server('never')
    renderWithProviders(<DealHost />)
    await nothingShown(waiting.jobAsks, 1)
  })

  it('asks for nothing without the Ops tick', async () => {
    const { asked, jobAsks } = server(lines([line()]), 'no_ops')
    renderWithProviders(<DealHost />)
    await waitFor(() => {
      expect(asked).toContain('/auth/me')
    })
    await nothingShown(jobAsks, 0)
  })

  it('never links to another site: an address that isn’t ours is plain words', async () => {
    server(lines([line({ link: '//elsewhere.example.test/job' })]))
    renderWithProviders(<DealHost />)
    expect(
      await screen.findByText('On site. Handover due Thu 10 Dec. On time.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('a company’s jobs', () => {
  it('lists each job by its site with its line, open to its job', async () => {
    const done = line({
      id: '3f2b9c1d-0000-4000-8000-000000000002',
      site_address: '',
      stage: 'done',
      stage_label: 'Done',
      done: true,
      status_label: 'Done',
      line: 'Done. Handed over 1 Dec 2026.',
      link: '/ops/jobs?job=3f2b9c1d-0000-4000-8000-000000000002',
    })
    const { jobAsks } = server(lines([line(), done]))
    renderWithProviders(<CompanyHost companyId="9001" />)
    const section = await screen.findByRole('region', { name: 'Jobs' })
    const rows = [...section.querySelectorAll('li')]
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Level 3, 1 Sample Street, Melbourne')
    expect(rows[0]).toHaveTextContent('On site. Handover due Thu 10 Dec. On time.')
    // With no site typed, the client's name stands for it.
    expect(rows[1]).toHaveTextContent('Northwind')
    expect(rows[1]).toHaveTextContent('Done. Handed over 1 Dec 2026.')
    expect(
      screen.getByRole('link', { name: 'On site. Handover due Thu 10 Dec. On time.' }),
    ).toHaveAttribute('href', `/ops/jobs?job=${JOB_ID}`)
    // All of them are listed: no "more" link.
    expect(screen.queryByRole('link', { name: /more in Ops/ })).not.toBeInTheDocument()
    expect(jobAsks()).toEqual(['/client-jobs/by-company/9001'])
  })

  it('links to the rest in Ops when the company has more than are listed', async () => {
    server(lines([line()], { total: 23 }))
    renderWithProviders(<CompanyHost companyId="9001" />)
    const more = await screen.findByRole('link', { name: 'See 22 more in Ops' })
    expect(more).toHaveAttribute('href', '/ops/jobs?company_id=9001')
  })

  it('shows no section without jobs, without the tick, or when the server says no', async () => {
    const none = server(lines([]))
    const first = renderWithProviders(<CompanyHost companyId="9001" />)
    await nothingShown(none.jobAsks, 1)
    first.unmount()
    const hidden = server(lines([line()], { can_see: false }))
    const second = renderWithProviders(<CompanyHost companyId="9001" />)
    await nothingShown(hidden.jobAsks, 1)
    second.unmount()
    const noTick = server(lines([line()]), 'no_ops')
    renderWithProviders(<CompanyHost companyId="9001" />)
    await waitFor(() => {
      expect(noTick.asked).toContain('/auth/me')
    })
    await nothingShown(noTick.jobAsks, 0)
  })

  it('says so when the read fails, and "Try again" reads the jobs again (PLAN-V40 T4-5)', async () => {
    const { answers, jobAsks } = server('fail')
    const { user } = renderWithProviders(<CompanyHost companyId="9001" />)
    const section = await screen.findByRole('region', { name: 'Jobs' })
    // One quiet line a screen reader hears, never an error box: the rest of the page is fine.
    const words = within(section).getByRole('status')
    expect(words).toHaveTextContent("The jobs couldn't be loaded.")
    expect(words).toHaveClass('text-muted-foreground')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('The rest of the page')).toBeInTheDocument()

    // It fails again: the line stays, and the button with it.
    await user.click(within(section).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(jobAsks()).toHaveLength(2)
    })
    expect(await within(section).findByText("The jobs couldn't be loaded.")).toBeInTheDocument()

    // The server is back: the jobs take the line's place.
    answers.now = lines([line()])
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(
      await screen.findByRole('link', { name: 'On site. Handover due Thu 10 Dec. On time.' }),
    ).toBeInTheDocument()
    expect(jobAsks()).toHaveLength(3)
    expect(screen.queryByText("The jobs couldn't be loaded.")).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('says the jobs are loading while "Try again" waits for its answer', async () => {
    const { answers } = server('fail')
    const { user } = renderWithProviders(<CompanyHost companyId="9001" />)
    const section = await screen.findByRole('region', { name: 'Jobs' })
    answers.now = 'never'
    await user.click(within(section).getByRole('button', { name: 'Try again' }))
    // The part stays where it is, so nothing under it jumps.
    expect(await within(section).findByRole('status')).toHaveTextContent('Loading the jobs.')
    expect(within(section).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('still shows nothing when the server refuses or has no such thing: that isn’t a failure', async () => {
    const refused = server('refused')
    const first = renderWithProviders(<CompanyHost companyId="9001" />)
    await nothingShown(refused.jobAsks, 1)
    first.unmount()
    const notHere = server('not_here')
    renderWithProviders(<CompanyHost companyId="9001" />)
    await nothingShown(notHere.jobAsks, 1)
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('never says a read failed to a person without the Ops tick: they aren’t asked for', async () => {
    const noTick = server('fail', 'no_ops')
    renderWithProviders(<CompanyHost companyId="9001" />)
    await waitFor(() => {
      expect(noTick.asked).toContain('/auth/me')
    })
    await nothingShown(noTick.jobAsks, 0)
    expect(screen.queryByText("The jobs couldn't be loaded.")).not.toBeInTheDocument()
  })

  it('asks for nothing for a company that isn’t in HubSpot yet', async () => {
    const { asked, jobAsks } = server(lines([line()]), 'off')
    renderWithProviders(<CompanyHost companyId={null} />)
    await waitFor(() => {
      expect(asked).toContain('/auth/me')
    })
    await nothingShown(jobAsks, 0)
  })
})
