/**
 * The monthly check on Key projects (PLAN-V38 T6-3, AI task 7): the fourth tile, and "Keep the list
 * right" from its Review. Each suggestion shows its reason (with the AI-made mark when AI wrote
 * it), its rules and its button; a take and its Undo happen in place, with the focus kept on the
 * one button; a refusal says why in plain words and the check is read again; a Viewer reads and
 * changes nothing; and the focus goes back to Review. Nothing goes to HubSpot, and no word says it
 * does. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import type { StrategyListCheck } from '@/api/hooks/strategy-check'
import type { Feature } from '@/auth/can'
import type { Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { strategyPerson as person } from '../now-fixtures'
import { listCheck, listCheckTile, suggestion } from './check-fixtures'
import { keyProjects, projectId } from './fixtures'
import KeyProjectsPage from './index'
import { API, changes, problem, serveProjects, type ServeOptions } from './test-server'

const RUN: Feature = 'strategy_meeting.run'
const JOIN: Feature = 'strategy_meeting.join'
const CHECK = `${API}/list-check`

/** Fabrikam Freight: an add, this quarter. Sample Health: an add, next quarter. Acme: a drop. */
const FABRIKAM = '9501'
const SAMPLE_HEALTH = '9502'
const ACME = '9003'

type Refusal = (call: Call) => Response | undefined

/**
 * The check's own fake server: it reads, takes and undoes as the backend does, one version up
 * each time, so a read after a press shows the press. `refuse` answers a take or an undo first.
 */
function checkRoutes(start: StrategyListCheck | Response, refuse: Record<string, Refusal> = {}) {
  let check = start
  const routes: Record<string, unknown> = {
    [CHECK]: () => (check instanceof Response ? check.clone() : Response.json(check)),
  }
  if (check instanceof Response) return routes
  for (const item of check.suggestions) {
    for (const move of ['take', 'undo'] as const) {
      routes[`${CHECK}/${item.hubspot_deal_id}/${move}`] = (call: Call) => {
        const refused = refuse[`${item.hubspot_deal_id}/${move}`]?.(call)
        if (refused) return refused
        if (check instanceof Response) return undefined
        const now = check.suggestions.find((one) => one.hubspot_deal_id === item.hubspot_deal_id)
        const version = (now?.version ?? 0) + 1
        const done = move === 'take'
        const id = now?.project_id ?? projectId(700)
        check = {
          ...check,
          suggestions: check.suggestions.map((one) =>
            one.hubspot_deal_id === item.hubspot_deal_id
              ? { ...one, done, version, project_id: id }
              : one,
          ),
        }
        return Response.json({
          id,
          hubspot_deal_id: item.hubspot_deal_id,
          deal_name: item.deal_name,
          company_name: item.company_name,
          group: item.group,
          focus: false,
          rating: null,
          strategy_on: null,
          on_list: item.kind === 'add' ? done : !done,
          version,
        })
      }
    }
  }
  return routes
}

interface ShowOptions extends ServeOptions {
  signIn?: SignIn
  width?: number
  check?: StrategyListCheck | Response
  refuse?: Record<string, Refusal>
}

function show({
  signIn = person('staff', [RUN]),
  width = 1440,
  check = listCheck(),
  refuse,
  ...options
}: ShowOptions = {}) {
  asWidth(width)
  const server = serveProjects(signIn, {
    list: keyProjects({ change: { list_check: listCheckTile() } }),
    ...options,
    more: { ...checkRoutes(check, refuse), ...options.more },
  })
  const view = renderWithProviders(<KeyProjectsPage />, {
    queryClient: server.queryClient,
    route: '/strategy-meeting',
  })
  return { ...view, calls: server.calls }
}

/** The tile's Review, once the list shows. */
async function review(): Promise<HTMLElement> {
  const tile = await screen.findByRole('region', { name: 'Monthly check' })
  return within(tile).getByRole('button', { name: 'Review' })
}

/** The pop-up, once its check is in. */
async function keepTheListRight(user: UserEvent): Promise<HTMLElement> {
  await user.click(await review())
  const dialog = await screen.findByRole('dialog', { name: 'Keep the list right' })
  await within(dialog).findByText(/^Checked on/)
  return dialog
}

/** A suggestion's row, by its deal. */
function row(dialog: HTMLElement, dealId: string): HTMLElement {
  const found = dialog.querySelector<HTMLElement>(`li[data-deal-id="${dealId}"]`)
  if (!found) throw new Error(`no row for ${dealId}`)
  return found
}

function reads(calls: readonly Call[]): number {
  return calls.filter((call) => call.method === 'GET' && call.path === CHECK).length
}

afterEach(() => {
  toast.dismiss()
})

describe('the fourth tile', () => {
  it('shows what is left from the monthly check, when it checked, and Review', async () => {
    show()
    await review()
    expect(
      [...document.querySelectorAll('[data-tile]')].map((one) => one.getAttribute('data-tile')),
    ).toEqual(['now', 'this-quarter', 'changed', 'list-check'])
    const tile = screen.getByRole('region', { name: 'Monthly check' })
    expect(within(tile).getByText('2 to add, 1 to drop')).toBeInTheDocument()
    expect(
      within(tile).getByText('Open deals, checked against the key project rules on 7 Dec.'),
    ).toBeInTheDocument()
  })

  it('shows "All done" once nothing is left, with Review still there', async () => {
    show({
      list: keyProjects({
        change: { list_check: listCheckTile({ to_add: 0, to_drop: 0, words: 'All done' }) },
      }),
    })
    const tile = await screen.findByRole('region', { name: 'Monthly check' })
    expect(within(tile).getByText('All done')).toBeInTheDocument()
    expect(within(tile).getByRole('button', { name: 'Review' })).toBeInTheDocument()
  })

  it('starts to read the check as the pointer comes to Review, and reads it once', async () => {
    const { user, calls, queryClient } = show()
    // Fresh for 15 seconds, as the app's own client keeps an answer (the tests' keeps none).
    const queries = queryClient.getDefaultOptions().queries
    queryClient.setDefaultOptions({ queries: { ...queries, staleTime: 15_000 } })
    const button = await review()
    expect(reads(calls)).toBe(0)
    await user.hover(button)
    await waitFor(() => {
      expect(reads(calls)).toBe(1)
    })
    await user.click(button)
    const dialog = await screen.findByRole('dialog', { name: 'Keep the list right' })
    expect(await within(dialog).findByText(/^Checked on/)).toBeInTheDocument()
    expect(reads(calls)).toBe(1)
  })

  it('leaves three tiles and no gap without a check, and never reads one', async () => {
    const { calls } = show({ list: keyProjects() })
    await screen.findByRole('region', { name: 'Key projects by group' })
    expect(document.querySelectorAll('[data-slot="tile-row"] > *')).toHaveLength(3)
    expect(screen.queryByRole('region', { name: 'Monthly check' })).toBeNull()
    expect(reads(calls)).toBe(0)
  })

  it('keeps room for four tiles while the list loads for the Run tick, three for the Join tick', () => {
    const run = show()
    expect(document.querySelectorAll('[data-slot="tile-row"] > *')).toHaveLength(4)
    run.unmount()
    show({ signIn: person('staff', [JOIN]), list: keyProjects() })
    expect(document.querySelectorAll('[data-slot="tile-row"] > *')).toHaveLength(3)
  })
})

describe('Keep the list right', () => {
  it('says when and what it checked, then each suggestion with its reason, its rules and its button', async () => {
    const { user, calls } = show()
    const dialog = await keepTheListRight(user)
    expect(dialog).toHaveAccessibleDescription(
      'Open deals and key projects, checked against the key project rules: A$2M or more, a Contour-style project we can win, good timing, a good connection and a growing business.',
    )
    expect(within(dialog).getByText('Checked on 7 Dec · 212 deals')).toBeInTheDocument()
    expect(
      within(dialog).getByText(
        'Code checks the value and the timing, and AI judges the other three.',
      ),
    ).toBeInTheDocument()

    const adds = within(dialog).getByRole('list', { name: 'To add' })
    const drops = within(dialog).getByRole('list', { name: 'To drop' })
    expect(
      within(adds)
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('data-deal-id')),
    ).toEqual([FABRIKAM, SAMPLE_HEALTH])
    expect(
      within(drops)
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('data-deal-id')),
    ).toEqual([ACME])

    const fabrikam = row(dialog, FABRIKAM)
    expect(fabrikam).toHaveTextContent('Fabrikam Freight · Melbourne · A$3.6M')
    expect(within(fabrikam).getByText('New head office for 300')).toBeInTheDocument()
    expect(
      within(fabrikam).getByText('Their lease ends in 2027, and they hired 80 people this year.'),
    ).toBeInTheDocument()
    expect(within(fabrikam).getByText('Written by AI')).toBeInTheDocument()
    expect(within(fabrikam).getByText('Meets all 5 rules.')).toBeInTheDocument()
    expect(
      within(fabrikam).getByRole('button', { name: 'Add to this quarter, Fabrikam Freight' }),
    ).toBeInTheDocument()

    // Code's reason: no AI-made mark.
    const health = row(dialog, SAMPLE_HEALTH)
    expect(within(health).queryByText('Written by AI')).toBeNull()
    expect(within(health).getByText('Meets 4 of 5: no good connection yet.')).toBeInTheDocument()
    expect(
      within(health).getByRole('button', { name: 'Add to next quarter, Sample Health' }),
    ).toBeInTheDocument()

    const acme = row(dialog, ACME)
    expect(
      within(acme).getByText('Meets 3 of 5: under A$2M and no sign of growth yet.'),
    ).toBeInTheDocument()
    expect(
      within(acme).getByRole('button', { name: 'Take it off, Acme Software' }),
    ).toBeInTheDocument()

    // Reading it changes nothing, and no word says HubSpot.
    expect(changes(calls)).toEqual([])
    expect(dialog).not.toHaveTextContent(/HubSpot/)
  })

  it('opens on its first lines, and gives the focus back to Review as it closes (Esc and Done)', async () => {
    const { user } = show()
    const dialog = await keepTheListRight(user)
    await waitFor(() => {
      expect(dialog.querySelector('[data-slot="list-check-body"]')).toHaveFocus()
    })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Keep the list right' })).toBeNull()
    })
    expect(await review()).toHaveFocus()

    await user.keyboard('{Enter}')
    const again = await screen.findByRole('dialog', { name: 'Keep the list right' })
    await user.click(within(again).getByRole('button', { name: 'Done' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Keep the list right' })).toBeNull()
    })
    expect(await review()).toHaveFocus()
  })

  it('adds a deal at a click, says so in place, and Undo takes it off again, with the focus kept on the one button', async () => {
    const { user, calls } = show()
    const dialog = await keepTheListRight(user)
    const fabrikam = row(dialog, FABRIKAM)
    const button = within(fabrikam).getByRole('button', {
      name: 'Add to this quarter, Fabrikam Freight',
    })
    await user.click(button)

    await within(fabrikam).findByText('Added to the list')
    expect(changes(calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: `${CHECK}/${FABRIKAM}/take`,
        body: { version: null },
      }),
    ])
    const undo = within(fabrikam).getByRole('button', { name: 'Undo, Fabrikam Freight' })
    expect(undo).toBe(button)
    expect(undo).toHaveFocus()
    expect(within(dialog).getByText('Added to the list: Fabrikam Freight.')).toHaveAttribute(
      'role',
      'status',
    )

    await user.click(undo)
    await waitFor(() => {
      expect(within(fabrikam).queryByText('Added to the list')).toBeNull()
    })
    // The version the take answered with.
    expect(changes(calls)[1]).toEqual(
      expect.objectContaining({
        method: 'POST',
        path: `${CHECK}/${FABRIKAM}/undo`,
        body: { version: 1 },
      }),
    )
    expect(
      within(fabrikam).getByRole('button', { name: 'Add to this quarter, Fabrikam Freight' }),
    ).toHaveFocus()
    expect(within(dialog).getByText('Taken off the list: Fabrikam Freight.')).toBeInTheDocument()
    expect(dialog).not.toHaveTextContent(/HubSpot/)
  })

  it('takes a project off with the version last read, and Undo puts it back with the newer one', async () => {
    const { user, calls } = show()
    const dialog = await keepTheListRight(user)
    const acme = row(dialog, ACME)
    await user.click(within(acme).getByRole('button', { name: 'Take it off, Acme Software' }))
    await within(acme).findByText('Taken off the list')
    expect(changes(calls)).toEqual([
      expect.objectContaining({ path: `${CHECK}/${ACME}/take`, body: { version: 4 } }),
    ])
    await user.click(within(acme).getByRole('button', { name: 'Undo, Acme Software' }))
    await waitFor(() => {
      expect(within(acme).queryByText('Taken off the list')).toBeNull()
    })
    expect(changes(calls)[1]).toEqual(
      expect.objectContaining({ path: `${CHECK}/${ACME}/undo`, body: { version: 5 } }),
    )
    expect(
      within(acme).getByRole('button', { name: 'Take it off, Acme Software' }),
    ).toBeInTheDocument()
  })

  it.each([
    [
      'project_changed',
      409,
      'Changed by someone else',
      'Someone changed this project since you opened it. Open it again to see the change.',
      'Someone changed this project meanwhile. It shows as it is now, so try again.',
    ],
    [
      'already_off_list',
      409,
      'Already off the list',
      'That project is off the key projects list already.',
      'Someone else changed this first. It shows as it is now.',
    ],
    [
      'list_full',
      409,
      'The list is full',
      'The key projects list holds 60 projects at most. Take some off first.',
      'The list is full. The key projects list holds 60 projects at most. Take some off first.',
    ],
    [
      'not_suggested',
      404,
      "Not in this month's check",
      "That deal isn't one of the monthly check's suggestions. Open Keep the list right again.",
      'The monthly check changed meanwhile. It shows as it is now.',
    ],
  ])(
    'says a refusal (%s) in plain words in its row, and reads the check again',
    async (code, status, title, detail, said) => {
      const { user, calls } = show({
        refuse: { [`${ACME}/take`]: () => problem(status, code, title, detail) },
      })
      const dialog = await keepTheListRight(user)
      const before = reads(calls)
      const acme = row(dialog, ACME)
      await user.click(within(acme).getByRole('button', { name: 'Take it off, Acme Software' }))
      expect(await within(acme).findByRole('alert')).toHaveTextContent(said)
      await waitFor(() => {
        expect(reads(calls)).toBeGreaterThan(before)
      })
      // Nothing changed here: the button is still there to try again.
      expect(within(acme).queryByText('Taken off the list')).toBeNull()
      expect(within(acme).getByRole('button', { name: 'Take it off, Acme Software' })).toHaveFocus()
    },
  )

  it("shows someone else's add as it is now, with Undo, when it was on the list already", async () => {
    let added = false
    const start = listCheck()
    const { user } = show({
      more: {
        [CHECK]: () =>
          Response.json(
            added
              ? {
                  ...start,
                  suggestions: start.suggestions.map((one) =>
                    one.hubspot_deal_id === FABRIKAM
                      ? { ...one, done: true, version: 1, project_id: projectId(700) }
                      : one,
                  ),
                }
              : start,
          ),
      },
      refuse: {
        [`${FABRIKAM}/take`]: () => {
          added = true
          return problem(
            409,
            'already_on_list',
            'Already on the list',
            'That deal is on the key projects list already.',
          )
        },
      },
    })
    const dialog = await keepTheListRight(user)
    const fabrikam = row(dialog, FABRIKAM)
    await user.click(
      within(fabrikam).getByRole('button', { name: 'Add to this quarter, Fabrikam Freight' }),
    )
    expect(await within(fabrikam).findByRole('alert')).toHaveTextContent(
      'Someone else changed this first. It shows as it is now.',
    )
    await within(fabrikam).findByText('Added to the list')
    expect(within(fabrikam).getByRole('button', { name: 'Undo, Fabrikam Freight' })).toHaveFocus()
  })

  it('says "No monthly check yet" in calm words when there is none, with no error box', async () => {
    const { user } = show({
      check: problem(
        404,
        'no_list_check',
        'No monthly check yet',
        "The list hasn't been checked yet. The check runs early each month.",
      ),
    })
    await user.click(await review())
    const dialog = await screen.findByRole('dialog', { name: 'Keep the list right' })
    expect(await within(dialog).findByText('No monthly check yet')).toBeInTheDocument()
    expect(
      within(dialog).getByText(
        "The list hasn't been checked yet. The check runs early each month.",
      ),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeInTheDocument()
  })

  it('says a failed read in the app’s words, with Try again', async () => {
    const { user } = show({
      check: problem(500, 'server_error', 'Something went wrong', 'Try again in a minute.'),
    })
    await user.click(await review())
    const dialog = await screen.findByRole('dialog', { name: 'Keep the list right' })
    expect(
      await within(dialog).findByText("The monthly check couldn't be loaded right now."),
    ).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it("says why AI's part is missing, and leaves out who checks what, when AI didn't judge", async () => {
    const note =
      "AI didn't check this time: Keep the list right had reached its AI limit for today. The next weekly start tries again."
    const { user } = show({
      check: listCheck({
        ai: false,
        ai_note: note,
        suggestions: [
          suggestion({
            ai_written: false,
            why: 'Its strategy date is this quarter, and the deal is worth A$3.6M.',
            rules_words: 'Meets both rules checked. AI checks the other 3 when it is on.',
          }),
        ],
      }),
    })
    const dialog = await keepTheListRight(user)
    expect(within(dialog).getByRole('note')).toHaveTextContent(note)
    expect(within(dialog).queryByText(/AI judges the other three/)).toBeNull()
    expect(within(dialog).queryByText('Written by AI')).toBeNull()
    expect(
      within(dialog).getByText('Meets both rules checked. AI checks the other 3 when it is on.'),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('list', { name: 'To drop' })).toBeNull()
  })

  it('says so in the serif voice when the check found nothing to change', async () => {
    const { user } = show({ check: listCheck({ suggestions: [], to_add: 0, to_drop: 0 }) })
    const dialog = await keepTheListRight(user)
    expect(within(dialog).getByText('Nothing to add or drop this month.')).toHaveClass('font-serif')
    expect(within(dialog).queryByRole('list')).toBeNull()
  })

  it('lets a Viewer with the Run tick read it all, and never offers a button that changes the list', async () => {
    const start = listCheck()
    const { user, calls } = show({
      signIn: person('viewer', [JOIN, RUN]),
      check: {
        ...start,
        suggestions: start.suggestions.map((one) =>
          one.hubspot_deal_id === FABRIKAM
            ? { ...one, done: true, project_id: projectId(700) }
            : one,
        ),
      },
    })
    const dialog = await keepTheListRight(user)
    expect(within(row(dialog, FABRIKAM)).getByText('Added to the list')).toBeInTheDocument()
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Done', 'Close'])
    expect(
      within(row(dialog, ACME)).getByText(
        'Nothing can start until the landlord finishes the building works.',
      ),
    ).toBeInTheDocument()
    expect(changes(calls)).toEqual([])
  })

  it('comes up from the bottom on a phone, with the same rows and buttons', async () => {
    const { user } = show({ width: 390 })
    const dialog = await keepTheListRight(user)
    expect(dialog).toHaveAttribute('data-slot', 'bottom-sheet')
    expect(
      within(row(dialog, ACME)).getByRole('button', { name: 'Take it off, Acme Software' }),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Keep the list right' })).toBeNull()
    })
    expect(await review()).toHaveFocus()
  })
})
