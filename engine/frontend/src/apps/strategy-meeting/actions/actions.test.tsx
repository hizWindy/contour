/**
 * Actions (PLAN-V38 T5-3, choice 29): a tick and its Undo, Mark done, Not yet, Close this one,
 * Close both, each tab, an empty tab and no actions yet, at 390 and 1440px and by keyboard alone;
 * then a Viewer, HubSpot writing off, a task deleted in HubSpot, a change of several that left one
 * as it was, AI task 5 off and the task check. Made-up names only (Sam, Jo and Alex Sample).
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import {
  actionId,
  actionsState,
  allActions,
  DONE_BEFORE_MINUTES,
  GONE_WORDS,
  NO_TASK_DONE_WORDS,
  NO_TASK_WORDS,
  noActionsState,
  NOT_YET_ANSWER,
  PAGE_WORDS,
  writingOff,
} from './fixtures'
import ActionsPage from './index'
import { DONE_TASK_LATER } from './words'
import { BASE, changesSent, RUN, sam, serveActions, type ActionsServer } from './test-server'

const PATH = '/strategy-meeting/actions'

// The toaster replays what is still on screen: each test starts with none.
afterEach(() => {
  toast.dismiss()
})
const MINE_LATE = 'Call the CFO about the lease options'
const MINE_LOOKS = 'Send the engagement letter'
const JO_REPLACED = 'Send the revised fit-out budget'
const JO_REPLACED_TOO = 'Book the site walk with the landlord'

function openPage(options: ActionsServer = {}, route = PATH) {
  const server = serveActions(options)
  const rendered = renderWithProviders(<ActionsPage />, { queryClient: server.queryClient, route })
  return { ...server, ...rendered }
}

/** Sam with the Run tick, under Everyone. */
function openEveryone(options: ActionsServer = {}) {
  return openPage({ signIn: sam('staff', [RUN]), ...options }, `${PATH}?view=everyone`)
}

/** What is on screen and not leaving (a leaving row is inert while it fades). */
function live<T extends Element>(found: T[]): T[] {
  return found.filter((element) => !element.closest('[inert]'))
}

function tickOf(what: string): HTMLElement | null {
  return live(screen.queryAllByRole('checkbox', { name: `Done: ${what}` }))[0] ?? null
}

function rowOf(what: string): HTMLElement | null {
  const rows = live([...document.querySelectorAll<HTMLElement>('[data-action-row]')])
  return rows.find((row) => within(row).queryByText(what) !== null) ?? null
}

/** A tile, by its name: the Late tile and the Late part of To do now share their heading. */
async function tile(name: string): Promise<HTMLElement> {
  return waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-tile="${name}"]`)
    expect(found).not.toBeNull()
    return found as HTMLElement
  })
}

async function loaded(): Promise<void> {
  await screen.findByRole('tablist', { name: 'Which actions' })
}

/** Presses Tab (or Shift+Tab, `back`) until `target` has the focus, as a keyboard reaches it. */
async function tabTo(user: UserEvent, target: HTMLElement, most = 40, back = false): Promise<void> {
  for (let presses = 0; presses < most && document.activeElement !== target; presses += 1) {
    await user.tab({ shift: back })
  }
  expect(document.activeElement).toBe(target)
}

/** Alt+T, Sonner's own keys to the toasts, then Tab to the toast's Undo and Enter. */
async function undoByKeyboard(user: UserEvent): Promise<void> {
  await user.keyboard('{Alt>}t{/Alt}')
  const undo = await screen.findByRole('button', { name: 'Undo' })
  await tabTo(user, undo, 6)
  await user.keyboard('{Enter}')
}

describe.each([390, 1440])('at %ipx, by keyboard alone', (width) => {
  beforeEach(() => {
    asWidth(width)
  })

  it('ticks an action: it leaves at once, the focus moves on, and Undo puts it back', async () => {
    const { calls, user } = openPage()
    await loaded()
    const tick = await waitFor(() => {
      const found = tickOf(MINE_LATE)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    await tabTo(user, tick)
    await user.keyboard(' ')

    // At once: out of reach while it leaves, and the focus on the next row's tick.
    await waitFor(() => {
      expect(rowOf(MINE_LATE)).toBeNull()
    })
    expect(document.activeElement).toBe(tickOf(MINE_LOOKS))
    expect(await screen.findByText(`Ticked: ${MINE_LATE}`)).toBeInTheDocument()
    expect(await screen.findByText('Done, and its HubSpot task too.')).toBeInTheDocument()
    expect(changesSent(calls)).toEqual([`POST /${actionId(3)}/done`])

    await undoByKeyboard(user)
    await waitFor(() => {
      expect(rowOf(MINE_LATE)).not.toBeNull()
    })
    await waitFor(() => {
      expect(changesSent(calls)).toEqual([
        `POST /${actionId(3)}/done`,
        `POST /${actionId(3)}/reopen`,
      ])
    })
    expect(await screen.findByText('Open again, and its HubSpot task too.')).toBeInTheDocument()
  })

  it("marks an action done on AI's proof, with AI's mark", async () => {
    const { calls, user } = openPage()
    await loaded()
    const row = await waitFor(() => {
      const found = rowOf(MINE_LOOKS)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(row).getByText(/the letter went out this morning/)).toBeInTheDocument()
    expect(within(row).getByText('Written by AI')).toBeInTheDocument()
    await tabTo(user, within(row).getByRole('button', { name: `Mark done: ${MINE_LOOKS}` }))
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(rowOf(MINE_LOOKS)).toBeNull()
    })
    expect(await screen.findByText(`Ticked: ${MINE_LOOKS}`)).toBeInTheDocument()
    expect(changesSent(calls)).toEqual([`POST /${actionId(4)}/done`])
  })

  it('says Not yet: the proof goes, the action stays open, and the focus is on its tick', async () => {
    const { calls, user } = openPage()
    await loaded()
    const row = await waitFor(() => {
      const found = rowOf(MINE_LOOKS)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    await tabTo(user, within(row).getByRole('button', { name: `Not yet: ${MINE_LOOKS}` }))
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(within(row).queryByText(/the letter went out this morning/)).toBeNull()
    })
    expect(document.activeElement).toBe(tickOf(MINE_LOOKS))
    expect(await screen.findByText(NOT_YET_ANSWER)).toBeInTheDocument()
    expect(rowOf(MINE_LOOKS)).not.toBeNull()
    expect(changesSent(calls)).toEqual([`POST /${actionId(4)}/not-yet`])
  })

  it('closes a replaced action under Everyone: Close this one, with Undo', async () => {
    const { calls, user } = openEveryone()
    await loaded()
    const row = await waitFor(() => {
      const found = rowOf(JO_REPLACED)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(
      within(row).getByText(
        'A newer action from 16 Dec replaces this: Send the second layout option.',
      ),
    ).toBeInTheDocument()
    await tabTo(user, within(row).getByRole('button', { name: `Close this one: ${JO_REPLACED}` }))
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(rowOf(JO_REPLACED)).toBeNull()
    })
    expect(await screen.findByText(`Closed: ${JO_REPLACED}`)).toBeInTheDocument()
    expect(await screen.findByText('Closed, and its HubSpot task too.')).toBeInTheDocument()
    expect(changesSent(calls)).toEqual([`POST /${actionId(1)}/close`])
  })

  it('closes both replaced late actions from the Late tile, after a confirm', async () => {
    const { calls, user } = openEveryone()
    await loaded()
    const button = await within(await tile('late')).findByRole('button', { name: 'Close both' })
    await tabTo(user, button)
    await user.keyboard('{Enter}')

    const confirm = await screen.findByRole('alertdialog', { name: 'Close both replaced actions?' })
    const list = within(confirm).getByRole('list', { name: 'The actions to close' })
    expect(within(list).getByText(JO_REPLACED)).toBeInTheDocument()
    expect(within(list).getByText(JO_REPLACED_TOO)).toBeInTheDocument()
    // Nothing goes before the click.
    expect(changesSent(calls)).toEqual([])
    await tabTo(user, within(confirm).getByRole('button', { name: 'Close both' }), 4)
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(rowOf(JO_REPLACED)).toBeNull()
      expect(rowOf(JO_REPLACED_TOO)).toBeNull()
    })
    expect(await screen.findByText('Closed both.')).toBeInTheDocument()
    expect(changesSent(calls)).toEqual(['POST /bulk'])
    const bulk = calls.find((call) => call.path === `${BASE}/bulk`)
    expect(bulk?.body).toEqual({ change: 'close', ids: [actionId(1), actionId(2)] })
    // The tile's button may go with the change: the focus is on the tab.
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: /To do now/ }))
    })

    await undoByKeyboard(user)
    await waitFor(() => {
      expect(rowOf(JO_REPLACED)).not.toBeNull()
    })
    expect(await screen.findByText('Opened 2 again.')).toBeInTheDocument()
  })
})

describe.each([390, 1440])('the tabs at %ipx, by keyboard alone', (width) => {
  beforeEach(() => {
    asWidth(width)
  })

  it('lists To do now as Late then Due this week, and moves to Later and Done by keyboard', async () => {
    const { user } = openPage()
    await loaded()
    // The parts of To do now, after the tiles: Late, then Due this week.
    const late = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot="late"]')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    const week = document.querySelector<HTMLElement>('[data-slot="this-week"]')
    expect(within(late).getByRole('heading', { level: 2, name: 'Late' })).toBeInTheDocument()
    expect(within(late).getByText('1 open')).toBeInTheDocument()
    expect(
      week && within(week).getByRole('heading', { level: 2, name: 'Due this week' }),
    ).toBeTruthy()
    expect(
      late.compareDocumentPosition(week as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(within(late).getByText(MINE_LATE)).toBeInTheDocument()
    expect(within(late).getByText('Late · due Tue 15 Dec')).toBeInTheDocument()
    expect(rowOf(MINE_LOOKS)).not.toBeNull()

    const now = screen.getByRole('tab', { name: /To do now/ })
    expect(now).toHaveAttribute('aria-selected', 'true')
    expect(now).toHaveTextContent('2 open · 1 late')
    await tabTo(user, now)
    await user.keyboard('{ArrowRight}')
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Later/ })).toHaveAttribute('aria-selected', 'true')
    })
    const later = await waitFor(() => {
      const found = rowOf('Send the cost plan before the review')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    // Its HubSpot task isn't made yet: the row says so, and a tick stays in Contour HQ.
    expect(within(later).getByText(NO_TASK_WORDS)).toBeInTheDocument()
    expect(within(later).getByText('Fri 8 Jan')).toBeInTheDocument()

    await user.keyboard('{ArrowRight}')
    const done = await waitFor(() => {
      const found = rowOf('Send the meeting notes to the landlord')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(done).getByText('Done · in HubSpot')).toBeInTheDocument()
    expect(within(done).getByText(/Ticked 16 Dec/)).toBeInTheDocument()
    // A done row has no tick, and no Undo unless it was ticked in this visit.
    expect(within(done).queryByRole('checkbox')).toBeNull()
    expect(within(done).queryByRole('button', { name: /Undo/ })).toBeNull()
  })

  it('shows Undo on the Done tab for an action ticked in this visit', async () => {
    const { calls, user } = openPage()
    await loaded()
    const tick = await waitFor(() => {
      const found = tickOf(MINE_LATE)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    await tabTo(user, tick)
    await user.keyboard(' ')
    await screen.findByText('Done, and its HubSpot task too.')
    // Back to the tabs, then the arrows to Done.
    await tabTo(user, screen.getByRole('tab', { name: /To do now/ }), 40, true)
    await user.keyboard('{ArrowRight}{ArrowRight}')
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /^Done/ })).toHaveAttribute('aria-selected', 'true')
    })
    const row = await waitFor(() => {
      const found = rowOf(MINE_LATE)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    await tabTo(user, within(row).getByRole('button', { name: `Undo: ${MINE_LATE}` }))
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(rowOf(MINE_LATE)).toBeNull()
    })
    await waitFor(() => {
      expect(changesSent(calls)).toEqual([
        `POST /${actionId(3)}/done`,
        `POST /${actionId(3)}/reopen`,
      ])
    })
  })

  it("says when a tab has nothing, and offers everyone's under Mine", async () => {
    const state = actionsState({
      rows: actionsState().rows.filter(
        (one) => one.group !== 'later' || one.owner?.name !== 'Sam Sample',
      ),
    })
    const { user } = openPage({ state }, `${PATH}?tab=later`)
    expect(await screen.findByRole('heading', { name: 'Nothing for later.' })).toBeInTheDocument()
    expect(screen.getByText('None of your actions is due after this week.')).toBeInTheDocument()
    await tabTo(user, screen.getByRole('button', { name: "Show everyone's" }))
    await user.keyboard('{Enter}')
    expect(await screen.findByText('Book the pricing review')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Everyone/ })).toHaveAttribute('aria-checked', 'true')
  })

  it('says no actions yet before a meeting agreed one: no tiles, no tabs and no Add button', async () => {
    openPage({ state: noActionsState() })
    expect(await screen.findByRole('heading', { name: 'No actions yet.' })).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Late' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Add/ })).toBeNull()
  })

  it('keeps Mine and Everyone, each with its count, in one switch', async () => {
    const { user } = openPage()
    await loaded()
    const mine = screen.getByRole('radio', { name: 'Mine · 3' })
    expect(mine).toHaveAttribute('aria-checked', 'true')
    await tabTo(user, mine)
    await user.keyboard('{ArrowRight}')
    expect(await screen.findByText(JO_REPLACED)).toBeInTheDocument()
    expect(screen.getByText(PAGE_WORDS)).toBeInTheDocument()
  })
})

describe('every state', () => {
  it('lets a Viewer read every action, with View only once and nothing to change', async () => {
    const { calls } = openPage({ signIn: sam('viewer') }, `${PATH}?view=everyone`)
    await loaded()
    expect(
      await screen.findByText('View only. You can see every action, but not tick or close one.'),
    ).toBeInTheDocument()
    expect(await screen.findByText(JO_REPLACED)).toBeInTheDocument()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: /Close|Mark|Not yet/ })).toBeNull()
    // A Viewer's check would be refused, so it is never asked.
    expect(calls.some((call) => call.path === `${BASE}/check`)).toBe(false)
  })

  it('puts a refused tick back, and says why in plain words, while HubSpot writing is off', async () => {
    const { user } = openPage({ refuse: () => writingOff() })
    await loaded()
    await waitFor(() => {
      expect(tickOf(MINE_LATE)).not.toBeNull()
    })
    await user.click(tickOf(MINE_LATE) as HTMLElement)
    expect(await screen.findByText('Sending to HubSpot is off')).toBeInTheDocument()
    expect(
      screen.getByText(
        "Sending to HubSpot is off for now, so the action wasn't ticked. An admin can switch it on.",
      ),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(tickOf(MINE_LATE)).not.toBeNull()
    })
    expect(tickOf(MINE_LATE)).not.toBeChecked()
  })

  it('says a task was deleted in HubSpot, and a tick there stays in Contour HQ', async () => {
    const { user } = openEveryone()
    await loaded()
    await user.click(screen.getByRole('tab', { name: /Later/ }))
    const row = await waitFor(() => {
      const found = rowOf('Book the pricing review')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(row).getByText(GONE_WORDS)).toBeInTheDocument()
    await user.click(within(row).getByRole('checkbox'))
    expect(
      await screen.findByText(
        "Done in Contour HQ only. Its HubSpot task isn't there any more: it may have been deleted in HubSpot.",
      ),
    ).toBeInTheDocument()
  })

  it('says what the minutes do for a done action with no HubSpot task yet', async () => {
    openPage({}, `${PATH}?tab=done`)
    const row = await waitFor(() => {
      const found = rowOf(DONE_BEFORE_MINUTES)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(row).getByText('Done')).toBeInTheDocument()
    expect(within(row).getByText(DONE_TASK_LATER)).toBeInTheDocument()
    expect(within(row).queryByText(NO_TASK_DONE_WORDS)).toBeNull()
  })

  it('ticks an action with no HubSpot task yet: its Done row says the minutes make and tick it', async () => {
    const { calls, user } = openPage({}, `${PATH}?tab=later`)
    const later = 'Send the cost plan before the review'
    await waitFor(() => {
      expect(tickOf(later)).not.toBeNull()
    })
    await user.click(tickOf(later) as HTMLElement)
    expect(
      await screen.findByText(
        'Done in Contour HQ only. Its HubSpot task is made when the minutes are sent.',
      ),
    ).toBeInTheDocument()
    expect(changesSent(calls)).toEqual([`POST /${actionId(8)}/done`])
    await user.click(screen.getByRole('tab', { name: /^Done/ }))
    const row = await waitFor(() => {
      const found = rowOf(later)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(row).getByText(DONE_TASK_LATER)).toBeInTheDocument()
    expect(within(row).queryByText(NO_TASK_WORDS)).toBeNull()
    expect(within(row).queryByText(NO_TASK_DONE_WORDS)).toBeNull()
  })

  it('says nothing of a HubSpot task on a closed action: it never gets one', async () => {
    const rows = allActions().map((one) =>
      one.what === DONE_BEFORE_MINUTES
        ? {
            ...one,
            status: 'closed' as const,
            on_time: null,
            mark: { kind: 'closed' as const, words: 'Closed' },
          }
        : one,
    )
    openPage({ state: actionsState({ rows }) }, `${PATH}?tab=done`)
    const row = await waitFor(() => {
      const found = rowOf(DONE_BEFORE_MINUTES)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(row).getByText('Closed')).toBeInTheDocument()
    expect(row.querySelector('[data-slot="task-not-made"]')).toBeNull()
    expect(within(row).queryByText(NO_TASK_DONE_WORDS)).toBeNull()
  })

  it('brings back what several at once left as it was, and lists why in an Ochre box', async () => {
    const refusal = writingOff("the action wasn't closed")
    const { user } = openEveryone({
      refuse: (id, change) => (change === 'close' && id === actionId(2) ? refusal : null),
    })
    await loaded()
    await user.click(await screen.findByRole('button', { name: 'Close both' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Close both' }))
    expect(await screen.findByText(`Closed 1 of 2. ${refusal.detail}`)).toBeInTheDocument()
    const box = await screen.findByRole('region', { name: '1 action was left as it was' })
    expect(within(box).getByText(`${JO_REPLACED_TOO}:`)).toBeInTheDocument()
    expect(box).toHaveTextContent(refusal.detail)
    await waitFor(() => {
      expect(rowOf(JO_REPLACED_TOO)).not.toBeNull()
    })
    expect(rowOf(JO_REPLACED)).toBeNull()
    await user.click(within(box).getByRole('button', { name: 'Hide this' }))
    expect(screen.queryByRole('region', { name: '1 action was left as it was' })).toBeNull()
  })

  it('has no Looks done tile, no proof and no gap with AI task 5 off', async () => {
    openPage({ state: actionsState({ aiOn: false }) })
    await loaded()
    expect(await screen.findByRole('region', { name: 'Done on time' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Looks done' })).toBeNull()
    expect(document.querySelectorAll('[data-slot="tile-row"] > [data-tile]')).toHaveLength(3)
    expect(screen.queryByText(/Looks done:/)).toBeNull()
  })

  it('checks HubSpot once as the page opens, and reads the list again when a task was done there', async () => {
    const { calls } = openPage({
      check: { checked: true, checked_at: null, done: 1, gone: 0, words: null },
    })
    await loaded()
    await waitFor(() => {
      expect(calls.filter((call) => call.path === `${BASE}/check`)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(
        calls.filter(
          (call) =>
            call.path === BASE &&
            call.search.includes('view=mine') &&
            call.search.includes('tab=now'),
        ).length,
      ).toBeGreaterThan(1)
    })
  })

  it("says in one quiet line why HubSpot wasn't read", async () => {
    const words = "HubSpot didn't answer, so a task done there will show here a little later."
    openPage({ check: { checked: false, checked_at: null, done: 0, gone: 0, words } })
    expect(await screen.findByText(words)).toBeInTheDocument()
  })

  it('shows the tiles as the server words them', async () => {
    openEveryone()
    await loaded()
    const late = await tile('late')
    expect(within(late).getByText('3')).toBeInTheDocument()
    expect(
      within(late).getByText('Jo and Sam: 3 from 9 Dec. Newer actions replace both.'),
    ).toBeInTheDocument()
    const looks = await tile('looks-done')
    expect(within(looks).getByText('2 actions')).toBeInTheDocument()
    expect(within(looks).getByRole('button', { name: 'Mark 2 done' })).toBeInTheDocument()
    const onTime = await tile('on-time')
    expect(within(onTime).getByText('26 of 32')).toBeInTheDocument()
    expect(
      within(onTime).getByText('Since 11 Nov. From the last meeting: 5 of 7.'),
    ).toBeInTheDocument()
  })
})
