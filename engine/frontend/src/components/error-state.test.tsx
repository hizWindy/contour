/**
 * The error box every page uses (PLAN-V15 T2-3): plain words, "Try again" always, and the
 * technical part folded away under "Details for support", with a Copy button.
 */
import { useQuery } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ApiProblem, api, unwrap } from '@/api/client'
import { renderWithProviders } from '@/test/render'
import { supportLines } from '@/lib/support'
import { ErrorState } from './error-state'

const SERVER_FAULT = new ApiProblem({
  title: 'Something went wrong on our side',
  detail: 'Try again. If it happens again, send this code to an admin: 7F3K92QD.',
  status: 500,
  code: 'internal_error',
  request_id: '7F3K92QD',
})

describe('ErrorState', () => {
  it('always has Try again, even when the page gives no retry of its own', () => {
    renderWithProviders(<ErrorState error={SERVER_FAULT} />)

    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('asks again for the failed reads on screen when the page gives no retry', async () => {
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        calls += 1
        return Promise.resolve(
          calls === 1
            ? Response.json({ title: 'x', status: 500 }, { status: 500 })
            : Response.json({ total: 0, items: [] }),
        )
      }),
    )
    function Page() {
      const leads = useQuery({
        queryKey: ['leads', 'error-state'],
        queryFn: async ({ signal }) => unwrap(await api.GET('/lead-finder/leads', { signal })),
      })
      return leads.isError ? (
        <ErrorState error={leads.error} />
      ) : (
        <p>{leads.data ? 'Loaded' : ''}</p>
      )
    }
    const { user } = renderWithProviders(<Page />)

    await user.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('Loaded')).toBeInTheDocument()
    expect(calls).toBe(2)
  })

  it("uses the page's own retry when it gives one", async () => {
    const onRetry = vi.fn()
    const { user } = renderWithProviders(
      <ErrorState error={SERVER_FAULT} onRetry={onRetry} retryLabel="Load again" />,
    )

    await user.click(screen.getByRole('button', { name: 'Load again' }))

    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('stays while it is asked for again, when the page says so', async () => {
    const onRetry = vi.fn()
    const box = (busy: boolean) => <ErrorState error={SERVER_FAULT} busy={busy} onRetry={onRetry} />
    const { user, rerender } = renderWithProviders(box(false))
    const button = screen.getByRole('button', { name: 'Try again' })
    const said = (): string | null | undefined =>
      button.parentElement?.querySelector('[aria-live]')?.textContent
    expect(said()).toBe('')
    await user.click(button)
    expect(onRetry).toHaveBeenCalledOnce()

    rerender(box(true))
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(said()).toBe('Trying again.')
    await user.keyboard('{Enter}')
    expect(onRetry).toHaveBeenCalledOnce()

    rerender(box(false))
    expect(button).toHaveFocus()
    expect(button).not.toHaveAttribute('aria-disabled')
    expect(said()).toBe("That didn't work.")
  })

  it('hands the focus to the panel it is in, when it goes with its own press', async () => {
    function Panel() {
      const [failed, setFailed] = useState(true)
      return (
        <div role="dialog" aria-label="A panel" tabIndex={-1}>
          {failed ? (
            <ErrorState
              error={SERVER_FAULT}
              onRetry={() => {
                setFailed(false)
              }}
            />
          ) : null}
        </div>
      )
    }
    const { user } = renderWithProviders(<Panel />)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'A panel' })).toHaveFocus()
  })

  it('asked for again with no press, once a minute: a screen reader hears nothing of it', () => {
    const box = (busy: boolean) => <ErrorState error={SERVER_FAULT} busy={busy} />
    const { rerender } = renderWithProviders(box(false))
    for (const busy of [true, false, true, false]) {
      rerender(box(busy))
      expect(screen.getByRole('alert').querySelector('[aria-live]')?.textContent).toBe('')
    }
  })

  it('folds the details for support away, and they hold what an admin needs', async () => {
    const { user } = renderWithProviders(<ErrorState error={SERVER_FAULT} />, {
      route: '/companies?q=abc',
    })
    const alert = screen.getByRole('alert')
    const details = alert.querySelector('details')

    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)
    await user.click(within(alert).getByText('Details for support'))
    expect(details?.open).toBe(true)

    const shown = within(details as HTMLElement)
    expect(shown.getByText('500')).toBeInTheDocument()
    expect(shown.getByText('internal_error')).toBeInTheDocument()
    expect(shown.getByText('7F3K92QD')).toBeInTheDocument()
  })

  it('copies the details in one go', async () => {
    const { user } = renderWithProviders(<ErrorState error={SERVER_FAULT} />)
    const alert = screen.getByRole('alert')
    await user.click(within(alert).getByText('Details for support'))

    await user.click(within(alert).getByRole('button', { name: 'Copy the details' }))

    const copied = await navigator.clipboard.readText()
    expect(copied).toContain('Status: 500')
    expect(copied).toContain('Code: internal_error')
    expect(copied).toContain('Request id: 7F3K92QD')
    expect(copied).toMatch(/Time: .+\(\d{4}-\d\d-\d\dT/)
    expect(copied).toContain('Page: /')
    await waitFor(() => {
      expect(within(alert).getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    })
  })

  it('says "No answer" and "None" when nothing reached the server', () => {
    const lines = Object.fromEntries(
      supportLines(new ApiProblem({ title: 't', status: 0, code: 'unreachable' }), '/x'),
    )

    expect(lines).toMatchObject({
      Status: 'No answer',
      Code: 'unreachable',
      'Request id': 'None',
      Page: '/x',
    })
  })

  it('lists the wrong fields of a 422 in plain words', () => {
    renderWithProviders(
      <ErrorState
        error={
          new ApiProblem({
            title: 'Some fields need a fix',
            status: 422,
            errors: [{ field: 'body.name', message: 'Fill this in.' }],
          })
        }
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('Name: Fill this in.')
  })
})
