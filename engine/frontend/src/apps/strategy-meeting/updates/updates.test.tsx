/**
 * Status updates on a laptop (PLAN-V38 T3-3's "Done when"): the tiles and the drafts side by side,
 * saving them all (the check, 5 seconds with Undo, then the save), Undo inside the 5 seconds, an
 * edit, "Don't fill", "Keep the old one", a save HubSpot didn't take with Try again, and the
 * states: none of mine, no HubSpot user, AI off and a Viewer. By keyboard alone too. Made-up names
 * only (Sam Sample, Jo Sample, Northwind).
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HOLD_MS } from '@/lib/hold'
import { mockApi } from '@/test/mock-api'
import { renderWithProviders, startManualClock } from '@/test/render'
import { asLaptop } from '@/test/screen'
import {
  contoso,
  CONTOSO,
  fabrikam,
  northwind,
  NORTHWIND,
  NORTHWIND_DRAFT,
  NORTHWIND_NOW,
  SAM,
  tailspin,
  updatesPage,
} from './fixtures'
import StatusUpdatesPage from './index'
import {
  AFTERNOON,
  BASE,
  holdCalls,
  onTheDayBefore,
  problem,
  sam,
  serveUpdates,
  writes,
  type UpdatesServer,
} from './test-server'

const ROUTE = '/strategy-meeting/updates'

function open(options: UpdatesServer = {}) {
  asLaptop()
  const server = serveUpdates(options)
  const view = renderWithProviders(<StatusUpdatesPage />, {
    queryClient: server.queryClient,
    route: ROUTE,
  })
  return { ...server, ...view }
}

/** A clock that moves only when the test says, on the day before the meeting. */
function exactClock(): void {
  startManualClock()
  vi.setSystemTime(AFTERNOON)
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function draft(name: string): HTMLElement {
  const card = screen
    .getAllByRole('article')
    .find((article) => within(article).queryByRole('heading', { level: 3, name }))
  if (!card) throw new Error(`No draft for ${name}`)
  return card
}

describe('Status updates on a laptop', () => {
  it('keeps the open tab’s underline whole: the tab row holds its tabs, and scrolls only on a phone', async () => {
    onTheDayBefore()
    open()
    const mine = await screen.findByRole('tab', { name: /^Your updates/, selected: true })
    expect(mine.querySelector('[data-slot="tab-indicator"]')).not.toBeNull()
    // jsdom has no layout, so the classes say it (`scripts/strategy-updates.js` measures it). A
    // row that scrolls sideways cuts off what sticks out below it too: on touch its 44px tabs did,
    // and the underline under them with it.
    const row = screen.getByRole('tablist', { name: 'Your updates or the team' })
    expect(row).toHaveClass('touch:h-auto', 'max-sm:overflow-x-auto')
    expect(row).not.toHaveClass('overflow-x-auto')
  })

  it('shows the meeting, who has not started, mine up to date, and the drafts side by side', async () => {
    onTheDayBefore()
    open()
    expect(
      await screen.findByText(
        'Your key projects, ready for the strategy meeting tomorrow, Tue 22 Dec, 9:00 am.',
      ),
    ).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name: 'Status updates' })).toBeVisible()
    const region = screen.getByRole('region', { name: 'Save your updates' })
    expect(within(region).getByText('2 of 4 ready')).toBeInTheDocument()

    const meeting = screen.getByRole('region', { name: 'Strategy meeting tomorrow, 9:00 am' })
    expect(within(meeting).getByText('11 of 18 projects ready')).toBeInTheDocument()
    expect(
      within(meeting).getByText('Ready means updated, or nothing new since the last update.'),
    ).toBeInTheDocument()
    const notStarted = screen.getByRole('region', { name: 'Not started' })
    expect(within(notStarted).getByText('Jo Sample')).toBeInTheDocument()
    expect(
      within(notStarted).getByText(
        '0 of 4 ready. AI has drafted all 4, so it takes about 2 minutes.',
      ),
    ).toBeInTheDocument()
    expect(within(notStarted).getByRole('button', { name: 'Remind Jo' })).toBeInTheDocument()
    const upToDate = screen.getByRole('region', { name: 'Yours, already up to date' })
    expect(within(upToDate).getByText('Nothing new since your update on 11 Dec')).toBeVisible()
    expect(within(upToDate).getByText('Saved today, 8:40 am')).toBeVisible()

    // Only the two drafts to check, each with AI's mark and what is in HubSpot now.
    expect(screen.getAllByRole('article')).toHaveLength(2)
    const northwindCard = draft('Northwind Traders')
    expect(within(northwindCard).getByText(NORTHWIND_DRAFT)).toBeVisible()
    expect(
      within(northwindCard).getByText('Written by AI. Check it before you send it.'),
    ).toBeVisible()
    expect(within(northwindCard).getByText('From the call with their CFO on 14 Dec.')).toBeVisible()
    expect(within(northwindCard).getByText('In HubSpot now, updated 10 Dec')).toBeVisible()
    expect(within(northwindCard).getByText('Will be saved')).toBeVisible()
    expect(
      within(northwindCard).getByText('Also fills an empty field: Contract by → Wed 30 Jun 2027'),
    ).toBeVisible()
    expect(within(northwindCard).getByText(', from the 9 Dec meeting notes')).toBeVisible()
    expect(
      screen.getByText('2 updates will go to HubSpot. It also fills 1 empty field.'),
    ).toBeVisible()
    expect(screen.getByRole('tab', { name: /^Your updates/ })).toHaveTextContent('2 to check')
    expect(await screen.findByRole('tab', { name: /^The team/ })).toHaveTextContent('2 of 4 ready')
    expect(screen.getByRole('button', { name: 'Save 2 updates to HubSpot' })).toBeEnabled()
  })

  it('saves them all: the check, 5 seconds with Undo, the save, and "You\'re ready"', async () => {
    exactClock()
    const { calls, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' }))
    const undo = await screen.findByRole('button', { name: 'Undo' })
    expect(undo).toHaveFocus()
    // Said once for a screen reader, and counted on screen.
    expect(
      screen.getAllByText('Saving to HubSpot in 5 s. Nothing has been sent yet.'),
    ).toHaveLength(2)
    expect(writes(calls)).toEqual(['POST /preview'])
    const check = calls.find((call) => call.path === `${BASE}/preview`)
    expect(check?.body).toEqual({
      items: [
        { project_id: NORTHWIND, version: 1 },
        { project_id: CONTOSO, version: 1 },
      ],
    })

    await wait(HOLD_MS - 1)
    expect(writes(calls)).toEqual(['POST /preview'])
    await wait(1)
    await waitFor(() => {
      expect(writes(calls)).toEqual(['POST /preview', 'POST /save'])
    })
    const save = calls.find((call) => call.path === `${BASE}/save`)
    expect(save?.body).toEqual({
      items: [
        { project_id: NORTHWIND, version: 1, write_id: 'write-01' },
        { project_id: CONTOSO, version: 1, write_id: 'write-02' },
      ],
    })
    expect(await screen.findByText('Saved to HubSpot at 4:12 pm')).toBeVisible()
    expect(screen.getByRole('link', { name: 'See key projects' })).toHaveAttribute(
      'href',
      '/strategy-meeting',
    )
    expect(
      screen.getByRole('heading', { level: 2, name: "You're ready for tomorrow." }),
    ).toBeVisible()
    expect(screen.getByText('All 4 of your key projects are up to date.')).toBeVisible()
    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.getByRole('link', { name: 'See key projects' })).toHaveFocus()
  })

  it('sends nothing when Undo is pressed inside the 5 seconds, or Esc', async () => {
    exactClock()
    const { calls, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' }))
    const undo = await screen.findByRole('button', { name: 'Undo' })
    await wait(1000)
    await user.click(undo)
    const again = await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' })
    expect(again).toHaveFocus()
    await wait(HOLD_MS * 2)
    expect(writes(calls)).toEqual(['POST /preview'])

    // Esc is Undo too.
    await user.click(again)
    await screen.findByRole('button', { name: 'Undo' })
    await wait(600)
    await user.keyboard('{Escape}')
    await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' })
    await wait(HOLD_MS * 2)
    expect(writes(calls)).toEqual(['POST /preview', 'POST /preview'])
  })

  it('edits one in the pop-up: the words, "Edited by you", and nothing sent yet', async () => {
    onTheDayBefore()
    const { calls, user } = open()
    await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    const card = draft('Northwind Traders')
    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit the update' })
    const words = within(dialog).getByRole('textbox', { name: 'Status update' })
    expect(words).toHaveFocus()
    expect(words).toHaveValue(NORTHWIND_DRAFT)
    expect(within(dialog).getByText('Waiting on their lease advice.')).toBeVisible()
    expect(
      within(dialog).getByText(
        'Nothing goes to HubSpot yet. Your changes go with the others when you save.',
      ),
    ).toBeVisible()
    expect(within(dialog).getByRole('textbox', { name: 'What' })).toHaveValue(
      'Send the Level 12 test fit',
    )
    // AI's fill of the empty Contract by, said under it as the card says it.
    expect(within(dialog).getByLabelText('Contract by')).toHaveAccessibleDescription(
      'AI fills it with Wed 30 Jun 2027 when you save. A date here replaces it.',
    )
    await user.clear(words)
    await user.type(words, 'Board meets on 4 Feb. Test fit goes to them first.')
    expect(within(dialog).getByRole('button', { name: "Back to the AI's draft" })).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    const patch = calls.find((call) => call.method === 'PATCH')
    expect(patch?.path).toBe(`${BASE}/${NORTHWIND}`)
    expect(patch?.body).toEqual({
      version: 1,
      choice: 'own',
      own_text: 'Board meets on 4 Feb. Test fit goes to them first.',
    })
    const edited = draft('Northwind Traders')
    expect(within(edited).getByText('Edited by you')).toBeVisible()
    expect(within(edited).getByText('Edited, will be saved')).toBeVisible()
    expect(
      within(edited).getByText('Board meets on 4 Feb. Test fit goes to them first.'),
    ).toBeVisible()
    expect(writes(calls)).toEqual([`PATCH /${NORTHWIND}`])
  })

  it('"Don\'t fill" leaves the field empty, and "Fill it" fills it again', async () => {
    onTheDayBefore()
    const { calls, user } = open()
    await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    await user.click(screen.getByRole('button', { name: "Don't fill: Contract by" }))
    expect(await screen.findByText('Contract by stays empty.')).toBeVisible()
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      version: 1,
      fills: [{ field: 'close_date', fill: false }],
    })
    expect(screen.getByText('2 updates will go to HubSpot.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Fill it: Contract by' }))
    expect(
      await screen.findByText('Also fills an empty field: Contract by → Wed 30 Jun 2027'),
    ).toBeVisible()
    expect(calls.filter((call) => call.method === 'PATCH').at(-1)?.body).toEqual({
      version: 2,
      fills: [{ field: 'close_date', fill: true }],
    })
  })

  it('"Keep the old one" keeps it, and the bar counts only what changes', async () => {
    onTheDayBefore()
    const { calls, user } = open()
    const heading = await screen.findByRole('heading', {
      level: 3,
      name: 'Contoso Pharmaceuticals',
    })
    const card = heading.closest('article') as HTMLElement
    await user.click(within(card).getByRole('button', { name: 'Keep the old one' }))
    expect(await within(card).findByText('Keeping the old update')).toBeVisible()
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      version: 1,
      choice: 'keep_old',
    })
    expect(screen.getByRole('button', { name: 'Save 1 update to HubSpot' })).toBeVisible()
    expect(
      screen.getByText(
        "1 update will go to HubSpot. It also fills 1 empty field. You're keeping the old update.",
      ),
    ).toBeVisible()
    await user.click(within(card).getByRole('button', { name: 'Use the draft' }))
    expect(await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' })).toBeVisible()
  })

  it('keeps a kept card\'s fill with "Don\'t fill", and names the next action that stays', async () => {
    onTheDayBefore()
    const { user } = open()
    const card = (
      await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    ).closest('article') as HTMLElement
    await user.click(within(card).getByRole('button', { name: 'Keep the old one' }))
    expect(await within(card).findByText('Keeping the old update')).toBeVisible()
    // Its fill is still saved, so it still shows, with "Don't fill".
    expect(
      within(card).getByText('Also fills an empty field: Contract by → Wed 30 Jun 2027'),
    ).toBeVisible()
    expect(within(card).getByRole('button', { name: "Don't fill: Contract by" })).toBeVisible()
    // The status and its next action stay as they are: the one there now, not the draft's.
    expect(within(card).getByText('Next action:').closest('p')).toHaveTextContent(
      'Next action: Call their CFO',
    )
    expect(within(card).queryByText(/Send the Level 12 test fit/)).toBeNull()
    expect(
      screen.getByText(
        "1 update will go to HubSpot. It also fills 1 empty field. You're keeping the old update.",
      ),
    ).toBeVisible()
  })

  it('edits a kept card from the next action there now, and a deal change keeps it kept', async () => {
    onTheDayBefore()
    const { calls, user } = open()
    const card = (
      await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    ).closest('article') as HTMLElement
    await user.click(within(card).getByRole('button', { name: 'Keep the old one' }))
    expect(await within(card).findByText('Keeping the old update')).toBeVisible()
    const lastPatch = () => calls.filter((call) => call.method === 'PATCH').at(-1)?.body
    const saveAndClose = async (dialog: HTMLElement) => {
      await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
    }

    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    const first = await screen.findByRole('dialog', { name: 'Edit the update' })
    // The words and the next action there now, its day and person too, not the draft's.
    expect(within(first).getByRole('textbox', { name: 'Status update' })).toHaveValue(NORTHWIND_NOW)
    expect(within(first).getByRole('textbox', { name: 'What' })).toHaveValue('Call their CFO')
    expect(within(first).getByLabelText('By when')).toHaveValue('2027-01-08')
    expect(within(first).getByRole('combobox', { name: 'Who' })).toHaveTextContent('Sam Sample')
    expect(within(first).getByRole('checkbox', { name: 'No next action' })).not.toBeChecked()
    fireEvent.change(within(first).getByLabelText('Contract by'), {
      target: { value: '2027-05-31' },
    })
    await saveAndClose(first)
    expect(lastPatch()).toEqual({ version: 2, fields: { close_on: '2027-05-31' } })
    expect(within(card).getByText('Keeping the old update')).toBeVisible()

    // New words: the next action there now goes back as it is, in parts, so the draft's never
    // takes its place.
    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    const second = await screen.findByRole('dialog', { name: 'Edit the update' })
    const words = within(second).getByRole('textbox', { name: 'Status update' })
    await user.clear(words)
    await user.type(words, 'Their board meets on 4 Feb.')
    await saveAndClose(second)
    expect(lastPatch()).toEqual({
      version: 3,
      choice: 'own',
      own_text: 'Their board meets on 4 Feb.',
      next_action: { what: 'Call their CFO', due_on: '2027-01-08', owner_id: SAM.id },
    })
    expect(within(card).getByText('Next action:').closest('p')).toHaveTextContent(
      'Next action: Call their CFO · Fri 8 Jan 2027 · Sam',
    )
  })

  it('"No next action" keeps none, never the draft\'s, and shows why HubSpot can\'t empty it', async () => {
    exactClock()
    const refused =
      "Next action is a HubSpot field, which can't be emptied from here. Change it in HubSpot."
    const { calls, user } = open({
      preview: (call) => {
        const items = (call.body as { items: { project_id: string; version: number }[] }).items
        return Response.json({
          items: items.map((item) => ({
            project_id: item.project_id,
            update_id: '44444444-5555-6666-7777-888888888801',
            version: item.version,
            write_id: item.project_id === CONTOSO ? 'write-02' : null,
            changes: [],
            problem: item.project_id === NORTHWIND ? refused : null,
          })),
        })
      },
    })
    await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    const card = draft('Northwind Traders')
    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit the update' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'No next action' }))
    // Its three boxes are off and empty: nothing, and not the draft's.
    const what = within(dialog).getByRole('textbox', { name: 'What' })
    expect(what).toBeDisabled()
    expect(what).toHaveValue('')
    expect(within(dialog).getByLabelText('By when')).toBeDisabled()
    expect(within(dialog).getByRole('combobox', { name: 'Who' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      version: 1,
      no_next_action: true,
    })
    expect(within(card).getByText('Next action:').closest('p')).toHaveTextContent(
      'Next action: No next action',
    )
    expect(within(card).queryByText(/Send the Level 12 test fit/)).toBeNull()

    // The check: HubSpot's field can't be emptied from here, said in the server's words.
    await user.click(screen.getByRole('button', { name: 'Save 2 updates to HubSpot' }))
    expect(await within(card).findByText(refused)).toBeVisible()
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(calls.find((call) => call.path === `${BASE}/save`)?.body).toEqual({
        items: [{ project_id: CONTOSO, version: 1, write_id: 'write-02' }],
      })
    })
  })

  it('marks each draft with its section, as Key projects does', async () => {
    onTheDayBefore()
    open()
    await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    const section = (name: string) =>
      draft(name).querySelector<HTMLElement>('[data-slot=update-section]')
    expect(section('Northwind Traders')).toHaveTextContent('To handover/strategy this quarter')
    expect(section('Contoso Pharmaceuticals')).toHaveTextContent('To contract next quarter')
    const mark = (name: string) => section(name)?.querySelector('[data-slot=section-mark]')
    expect(mark('Northwind Traders')).toHaveAttribute('data-tone', 'now')
    expect(mark('Contoso Pharmaceuticals')).toHaveAttribute('data-tone', 'next')
    // Decoration: the title beside it says which section it is.
    expect(mark('Northwind Traders')).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows a save HubSpot did not take as "Not saved", with Try again', async () => {
    exactClock()
    const reason = "HubSpot didn't answer, so this update wasn't saved. Try again in a minute."
    const { calls, user } = open({
      // HubSpot takes Contoso's and not Northwind's: the server keeps each as it went.
      save: (call, state) => {
        const failed = northwind({ version: 2, state: 'not_saved', error: reason })
        const saved = contoso({ version: 2, state: 'saved', ready: true, ready_reason: 'updated' })
        state.page = {
          ...state.page,
          items: state.page.items.map((item) =>
            item.project_id === NORTHWIND ? failed : item.project_id === CONTOSO ? saved : item,
          ),
        }
        void call
        return Response.json({
          items: [
            { project_id: NORTHWIND, saved: false, problem: reason, card: failed },
            { project_id: CONTOSO, saved: true, problem: null, card: saved },
          ],
        })
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' }))
    await screen.findByRole('button', { name: 'Undo' })
    await wait(HOLD_MS)
    const card = (await screen.findByText(reason)).closest('article') as HTMLElement
    expect(await within(card).findByText('Not saved')).toBeVisible()
    expect(screen.getAllByRole('article')).toHaveLength(1)
    await user.click(within(card).getByRole('button', { name: 'Try again' }))
    await screen.findByRole('button', { name: 'Undo' })
    expect(calls.filter((call) => call.path === `${BASE}/preview`).at(-1)?.body).toEqual({
      items: [{ project_id: NORTHWIND, version: 2 }],
    })
  })

  it('keeps a card the check refused, with its reason, and saves the rest', async () => {
    exactClock()
    const reason = 'This update changed since you opened it. Check it, then save again.'
    const { calls, user } = open({
      preview: (call) => {
        const items = (call.body as { items: { project_id: string; version: number }[] }).items
        return Response.json({
          items: items.map((item) => ({
            project_id: item.project_id,
            update_id: '44444444-5555-6666-7777-888888888801',
            version: item.version,
            write_id: item.project_id === CONTOSO ? 'write-02' : null,
            changes: [],
            problem: item.project_id === NORTHWIND ? reason : null,
          })),
        })
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' }))
    expect(await screen.findByText(reason)).toBeVisible()
    await wait(HOLD_MS)
    await waitFor(() => {
      expect(calls.find((call) => call.path === `${BASE}/save`)?.body).toEqual({
        items: [{ project_id: CONTOSO, version: 1, write_id: 'write-02' }],
      })
    })
  })

  it('works by keyboard alone: Save, Esc, then Edit and back', async () => {
    exactClock()
    const { calls, user } = open()
    const save = await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' })
    save.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('button', { name: 'Undo' })).toHaveFocus()
    await wait(600)
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' })).toHaveFocus()

    const edit = within(draft('Contoso Pharmaceuticals')).getByRole('button', { name: 'Edit' })
    edit.focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Edit the update' })
    expect(within(dialog).getByRole('textbox', { name: 'Status update' })).toHaveFocus()
    await user.keyboard(' Their legal team asked for one change.')
    await user.tab()
    expect(within(dialog).getByRole('button', { name: "Back to the AI's draft" })).toHaveFocus()
    // Save changes, by its keys.
    within(dialog).getByRole('button', { name: 'Save changes' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(edit).toHaveFocus()
    expect(calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({ choice: 'own' })
    expect(within(draft('Contoso Pharmaceuticals')).getByText('Edited by you')).toBeVisible()
  })
})

describe('A busy button keeps the focus (DESIGN.md)', () => {
  it('keeps it on Save while it checks, then on "Saving…" once Undo has gone', async () => {
    exactClock()
    const hold = holdCalls(
      (call) => call.path === `${BASE}/preview` || call.path === `${BASE}/save`,
    )
    const { calls, user } = open({ held: hold.held })
    const save = await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' })
    save.focus()
    await user.keyboard('{Enter}')
    // The same button: its words swap, and it is marked off, never disabled.
    await waitFor(() => {
      expect(save).toHaveAttribute('aria-disabled', 'true')
    })
    expect(save).toHaveTextContent('Checking…')
    expect(save).not.toBeDisabled()
    expect(save).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(writes(calls)).toEqual(['POST /preview'])

    hold.release()
    expect(await screen.findByRole('button', { name: 'Undo' })).toHaveFocus()
    await wait(HOLD_MS)
    const saving = await screen.findByRole('button', { name: 'Saving…' })
    await waitFor(() => {
      expect(saving).toHaveFocus()
    })
    expect(saving).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Enter}')
    expect(writes(calls)).toEqual(['POST /preview', 'POST /save'])

    hold.release()
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'See key projects' })).toHaveFocus()
    })
    expect(writes(calls)).toEqual(['POST /preview', 'POST /save'])
  })

  it("keeps it on Edit's Save while it saves, and a second Enter sends nothing", async () => {
    exactClock()
    const hold = holdCalls((call) => call.method === 'PATCH')
    const { calls, user } = open({ held: hold.held })
    await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' })
    const edit = within(draft('Contoso Pharmaceuticals')).getByRole('button', { name: 'Edit' })
    await user.click(edit)
    const dialog = await screen.findByRole('dialog', { name: 'Edit the update' })
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Status update' }),
      ' Their legal team asked for one change.',
    )
    const save = within(dialog).getByRole('button', { name: 'Save changes' })
    save.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(save).toHaveAttribute('aria-disabled', 'true')
    })
    expect(save).toHaveTextContent('Saving changes…')
    expect(save).not.toBeDisabled()
    expect(save).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1)

    hold.release()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(edit).toHaveFocus()
    })
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1)
  })

  it('keeps it on Try again while it checks, and a second Enter sends nothing', async () => {
    exactClock()
    const reason = "HubSpot didn't answer, so this update wasn't saved. Try again in a minute."
    let previews = 0
    const hold = holdCalls((call) => call.path === `${BASE}/preview` && ++previews > 1)
    const { calls, user } = open({
      held: hold.held,
      // HubSpot takes Contoso's and not Northwind's, as in the test above.
      save: (_call, state) => {
        const failed = northwind({ version: 2, state: 'not_saved', error: reason })
        const saved = contoso({ version: 2, state: 'saved', ready: true, ready_reason: 'updated' })
        state.page = {
          ...state.page,
          items: state.page.items.map((item) =>
            item.project_id === NORTHWIND ? failed : item.project_id === CONTOSO ? saved : item,
          ),
        }
        return Response.json({
          items: [
            { project_id: NORTHWIND, saved: false, problem: reason, card: failed },
            { project_id: CONTOSO, saved: true, problem: null, card: saved },
          ],
        })
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Save 2 updates to HubSpot' }))
    await screen.findByRole('button', { name: 'Undo' })
    await wait(HOLD_MS)
    const card = (await screen.findByText(reason)).closest('article') as HTMLElement
    const tryAgain = await within(card).findByRole('button', { name: 'Try again' })
    tryAgain.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(tryAgain).toHaveAttribute('aria-disabled', 'true')
    })
    expect(tryAgain).not.toBeDisabled()
    expect(tryAgain).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(calls.filter((call) => call.path === `${BASE}/preview`)).toHaveLength(2)

    hold.release()
    expect(await screen.findByRole('button', { name: 'Undo' })).toHaveFocus()
    expect(calls.filter((call) => call.path === `${BASE}/preview`)).toHaveLength(2)
  })
})

describe('Status updates in each state', () => {
  it('says so, with the team one click away, when none of the key projects is mine', async () => {
    onTheDayBefore()
    const page = updatesPage({
      items: [],
      tiles: { ...updatesPage().tiles, mine_up_to_date: [] },
    })
    const { user } = open({ page })
    expect(
      await screen.findByRole('heading', { level: 2, name: 'None of the key projects is yours.' }),
    ).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Save your updates' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Yours, already up to date' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'See the team' }))
    expect(await screen.findByRole('tab', { name: /^The team/, selected: true })).toBeVisible()
  })

  it('says why for someone with no HubSpot user, who reads only', async () => {
    onTheDayBefore()
    const page = updatesPage({ items: [], tiles: { ...updatesPage().tiles, mine_up_to_date: [] } })
    open({ page, signIn: sam('staff', ['strategy_meeting.join'], 'none') })
    expect(
      await screen.findByText(
        "Your account has no HubSpot user, so no key project is yours to update. You can still see who's ready. Your Platform admin can set your HubSpot user.",
      ),
    ).toBeVisible()
  })

  it('says the list is empty before it has key projects', async () => {
    onTheDayBefore()
    const page = updatesPage({
      items: [],
      tiles: { projects: 0, ready: 0, not_started: [], mine_up_to_date: [] },
    })
    open({ page, signIn: sam('staff', ['strategy_meeting.run']) })
    expect(
      await screen.findByRole('heading', { level: 2, name: 'No key projects yet.' }),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Set up Key projects' })).toHaveAttribute(
      'href',
      '/strategy-meeting',
    )
  })

  it("shows code's draft with no AI mark when AI is off, and why", async () => {
    onTheDayBefore()
    const note = "AI couldn't write this draft, so this is the last update and what changed since."
    const page = updatesPage({
      ai_on: false,
      items: [
        northwind({
          draft: { ...northwind().draft, by: 'code', source: null, note, made_at: null },
        }),
        fabrikam(),
        tailspin(),
      ],
    })
    open({ page })
    await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    const card = draft('Northwind Traders')
    expect(within(card).queryByText('Written by AI. Check it before you send it.')).toBeNull()
    expect(within(card).getByText('Draft')).toBeVisible()
    expect(within(card).getByText(note)).toBeVisible()
    expect(
      screen.getByText(
        "AI drafts are off, so each draft is your last update and what's new since.",
      ),
    ).toBeVisible()
  })

  it("gives a Viewer no buttons but a project's name, which only reads: the drafts read only", async () => {
    onTheDayBefore()
    const page = updatesPage({
      can_save: false,
      items: updatesPage().items.map((item) => ({ ...item, can_edit: false })),
    })
    open({ page, signIn: sam('viewer', ['strategy_meeting.join']) })
    await screen.findByRole('heading', { level: 3, name: 'Northwind Traders' })
    for (const card of screen.getAllByRole('article')) {
      // The one button is the project's name, which opens its panel to read (PLAN-V40 choice 43).
      const buttons = within(card).queryAllByRole('button')
      expect(buttons).toHaveLength(1)
      expect(buttons[0]).toHaveAttribute('data-project-name')
    }
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Remind/ })).toBeNull()
    expect(
      screen.getByText('As a Viewer, you can read these updates, and change or save nothing.'),
    ).toBeVisible()
  })

  it('shows its words when the updates cannot be read, with Try again', async () => {
    onTheDayBefore()
    asLaptop()
    const { queryClient } = serveUpdates()
    mockApi({ [BASE]: () => problem(503, 'busy', 'Try again in a few seconds.') })
    renderWithProviders(<StatusUpdatesPage />, { queryClient, route: ROUTE })
    expect(await screen.findByText("Your updates couldn't be loaded right now.")).toBeVisible()
    expect(screen.getByRole('button', { name: /Try again/ })).toBeVisible()
  })
})
