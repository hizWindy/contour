/**
 * A promise follows its task (PLAN-V41 T3-9): once a task is ticked done on Tasks or on Today, the
 * promise it was made for says "Looks done" on a page read before, and an Undo takes that back.
 * The fake server marks the promise with the task, as the real one does. Made-up names only.
 */
import { screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tasksListKey } from '@/api/hooks/assistant'
import { queryKeys } from '@/api/query'
import { LOGISTICS, promise, promisesServer } from '@/apps/companies/promises/fixtures'
import { WhatWePromised } from '@/apps/companies/promises/what-we-promised'
import { signedInAs } from '@/apps/research/test-reports'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { task as todayTask } from '../today/fixtures'
import { useTaskDone } from '../today/use-done'
import { item, tasks, TEST_NOW } from './fixtures'
import { useTaskChanges } from './use-changes'

const TASK = '/api/v1/companies/assistant/tasks/t1'
const noContent = (): Response => new Response(null, { status: 204 })

/** A page with what we promised on it, and a Done as Tasks and as Today has it. */
function Page() {
  const onTasks = useTaskChanges()
  const onToday = useTaskDone()
  return (
    <>
      <button
        onClick={() => {
          onTasks.done(item())
        }}
      >
        Done on Tasks
      </button>
      <button
        onClick={() => {
          onToday(todayTask({ id: 't1' }))
        }}
      >
        Done on Today
      </button>
      <WhatWePromised companyKey={LOGISTICS.key} companyName={LOGISTICS.name} level={2} />
    </>
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
})

afterEach(() => {
  toast.dismiss()
})

describe('what we promised, after a task is ticked', () => {
  it.each(['Done on Tasks', 'Done on Today'])(
    '%s: it says so at once, and not after Undo',
    async (name) => {
      let state: 'open' | 'done' = 'open'
      const as = (next: 'open' | 'done') => () => {
        state = next
        server.promises[LOGISTICS.key] = [promise('p1', { task_state: state })]
        return noContent()
      }
      mockApi({ [`${TASK}/done`]: as('done'), [`${TASK}/reopen`]: as('open') })
      const server = promisesServer({
        behind: true,
        promises: { [LOGISTICS.key]: [promise('p1', { task_state: 'open' })] },
      })
      const queryClient = createTestQueryClient()
      queryClient.setQueryData(queryKeys.auth.me(), signedInAs('staff', ['companies.meetings']))
      queryClient.setQueryData(tasksListKey('mine'), tasks())
      const { user } = renderWithProviders(<Page />, { queryClient })
      expect(await screen.findByText('In HubSpot tasks')).toBeVisible()

      await user.click(screen.getByRole('button', { name }))
      expect(await screen.findByText('Looks done')).toBeVisible()
      await user.click(await screen.findByRole('button', { name: 'Undo' }))
      expect(await screen.findByText('In HubSpot tasks')).toBeVisible()
      await waitFor(() => {
        expect(screen.queryByText('Looks done')).toBeNull()
      })
    },
  )
})
