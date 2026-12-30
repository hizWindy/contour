/**
 * Minutes (PLAN-V38 T4-5, choices 26 and 27): the tiles and the two tabs; what goes out, with a
 * group's tick and a single part's; the main button's words, at 1440 and 390px; the 5 second hold
 * and its Undo; what a send did, and a failed part's Try again; the Summary's edit and "Back to the
 * AI's summary"; "Send the summary" alone; the email's preview; a reader, HubSpot down, AI off, no
 * meeting yet and a meeting on now; and the earlier meetings. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Feature } from '@/auth/can'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { strategyPerson } from '../now-fixtures'
import {
  CHRIS,
  EMAIL_JO,
  EMAIL_KEYS,
  findingsOf,
  HUBSPOT_KEYS,
  meetingListOf,
  meetingOf,
  MINUTES_API,
  minutesOf,
  sentResult,
  serveMinutes,
  SUMMARY_POINT,
  summaryPointOf,
  TASK_ONE,
  TASK_TWO,
  writesTo,
  type ServeMinutes,
} from './fixtures'
import MinutesPage from './index'
import type { Minutes } from './queries'
import { ADDED_STAY, DONE_ALREADY, DONE_ALREADY_SENT, POINT_TOO_LATE } from './words'

const JOIN: Feature = 'strategy_meeting.join'
const RUN: Feature = 'strategy_meeting.run'
const ROUTE = '/strategy-meeting/minutes'

function open(given: ServeMinutes = {}, signIn = strategyPerson('staff', [RUN])) {
  const server = serveMinutes(signIn, given)
  const view = renderWithProviders(<MinutesPage />, {
    queryClient: server.queryClient,
    route: ROUTE,
  })
  return { ...server, ...view }
}

const MAIN = /^(Send to HubSpot and the team|Send to HubSpot|Send to the team|Nothing to send)$/

function mainButton(): HTMLElement {
  return screen.getByRole('button', { name: MAIN })
}

/** The hold's 5 seconds, run on the fake clock. */
async function waitOut(ms = 5000): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function ready(): Promise<void> {
  await screen.findByRole('heading', { name: 'What goes out' })
}

/** The minutes' reads so far. */
function reads(calls: ReturnType<typeof open>['calls']): number {
  return calls.filter((call) => call.method === 'GET' && call.path === MINUTES_API).length
}

/** The minutes with a point added from the transcript, after the summary's own. */
function withAdded(change: Partial<Minutes> = {}): Minutes {
  const base = minutesOf(change)
  return {
    ...base,
    summary: {
      ...base.summary,
      lines: [...base.summary.lines, SUMMARY_POINT],
      added: [SUMMARY_POINT],
    },
  }
}

/** The summary was emailed at 10:02 am. */
const EMAILED: Partial<Minutes> = {
  summary_sent_at: '2026-12-14T23:02:00Z',
  sent_words: 'Sent to 3 people at 10:02 am',
}

describe('Minutes on a laptop', () => {
  it('shows the four tiles, the two tabs and what goes out, in its four groups', async () => {
    asWidth(1440)
    open()
    await ready()
    for (const name of [
      'Latest meeting',
      'Ready to send',
      'Projects discussed',
      'BD this quarter',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    }
    expect(screen.getByText('52 minutes · 3 came')).toBeInTheDocument()
    expect(screen.getByText('From the live notes')).toBeInTheDocument()
    expect(screen.getByText('2 tasks and 1 change')).toBeInTheDocument()
    expect(screen.getByText('2 deal notes and 3 emails. Not sent yet.')).toBeInTheDocument()
    expect(screen.getByText('14 of 18')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Not discussed: Saltbush Labs, Meridian Institute, Tidewater Co and Lumen Studio.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Up A$1M in the meeting.')).toBeInTheDocument()
    const tabs = screen.getByRole('tablist', { name: 'Which meeting' })
    expect(within(tabs).getByRole('tab', { name: /Tue 15 Dec/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(
      within(tabs).getByRole('tab', {
        name: /Earlier meetings 1 since 8 Dec · 5 of 7 actions on time/,
      }),
    ).toBeInTheDocument()
    for (const name of [
      'Tasks in HubSpot',
      'Changes to deals and tasks',
      'A note on each deal discussed',
      'An email to each person',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    }
    expect(
      screen.getByText("Untick anything that's wrong. Nothing goes out until you press Send."),
    ).toBeInTheDocument()
    expect(
      screen.getByText("2 of 2 · one per action, on each owner's Tasks page"),
    ).toBeInTheDocument()
    expect(
      screen.getByText('3 of 3 people · their own actions first, then the summary'),
    ).toBeInTheDocument()
    // Before a transcript, the invite to upload one.
    expect(
      await screen.findByRole('heading', { name: 'Recorded on Teams, Zoom or Google Meet?' }),
    ).toBeInTheDocument()
  })

  it('opens a group to tick single parts, and the group tick follows', async () => {
    asWidth(1440)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, calls } = open()
    await ready()
    await user.click(screen.getByRole('button', { name: 'Show the 2 tasks' }))
    const one = screen.getByRole('checkbox', { name: 'Send the test fit' })
    expect(one).toHaveAttribute('aria-checked', 'true')
    // Its project's name is a link now, so the line is read as the row's words.
    expect(one.closest('li')).toHaveTextContent('Northwind fit-out · Jo Sample · by Fri 18 Dec')
    expect(screen.getByText('From the transcript · 09:24')).toBeInTheDocument()
    await user.click(one)
    expect(screen.getByRole('checkbox', { name: 'Send all the tasks' })).toHaveAttribute(
      'aria-checked',
      'mixed',
    )
    expect(
      screen.getByText("1 of 2 · one per action, on each owner's Tasks page"),
    ).toBeInTheDocument()
    // The group's tick ticks them all again, then unticks them all.
    await user.click(screen.getByRole('checkbox', { name: 'Send all the tasks' }))
    expect(one).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('checkbox', { name: 'Send all the tasks' }))
    expect(one).toHaveAttribute('aria-checked', 'false')
    await user.click(one)
    await user.click(mainButton())
    await waitOut()
    await waitFor(() => {
      expect(writesTo(calls, '/send')).toHaveLength(1)
    })
    expect(writesTo(calls, '/send')[0]?.body).toEqual({
      keys: [
        TASK_ONE,
        ...HUBSPOT_KEYS.filter((key) => key !== TASK_ONE && key !== TASK_TWO),
        ...EMAIL_KEYS,
      ],
    })
  })

  it('shows a deal’s change as the tab makes it: its close date, from and to', async () => {
    asWidth(1440)
    const { user } = open()
    await ready()
    // One change: its Show reads right for one.
    await user.click(screen.getByRole('button', { name: 'Show the 1 change' }))
    const row = screen.getByRole('checkbox', { name: 'Northwind fit-out' }).closest('li')
    expect(row).toHaveTextContent('Close date: from Fri 12 Mar 2027 to Fri 9 Apr 2027')
    expect(screen.getByRole('button', { name: 'Hide the 1 change' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  it('holds the send 5 seconds, and Undo sends nothing', async () => {
    asWidth(1440)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, calls } = open()
    await ready()
    await user.click(mainButton())
    const undo = screen.getByRole('button', { name: 'Undo' })
    expect(undo).toHaveFocus()
    // Short in the header, beside Undo: the line under What goes out says the rest.
    expect(screen.getAllByText('Sending in 5 s.').length).toBeGreaterThan(0)
    await waitOut(600)
    await user.click(undo)
    await waitOut(6000)
    expect(writesTo(calls, '/send')).toEqual([])
    expect(mainButton()).toHaveFocus()
    expect(screen.getByText('Nothing was sent.')).toBeInTheDocument()
  })

  it('sends after 5 seconds, says what went, and marks each part sent', async () => {
    asWidth(1440)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, calls } = open()
    await ready()
    await user.click(mainButton())
    await waitOut()
    const said = await screen.findByText(
      'Sent: 2 tasks, 1 change and a note on 2 deals in HubSpot, and 3 emails to the team.',
    )
    expect(said.closest('[data-slot="minutes-sent"]')).toHaveFocus()
    expect(writesTo(calls, '/send')[0]?.body).toEqual({ keys: [...HUBSPOT_KEYS, ...EMAIL_KEYS] })
    // Nothing is left: the main button goes, and "See all actions" comes.
    expect(screen.queryByRole('button', { name: MAIN })).toBeNull()
    expect(screen.getByRole('link', { name: 'See all actions' })).toHaveAttribute(
      'href',
      '/strategy-meeting/actions',
    )
    expect(screen.getByText('All sent')).toBeInTheDocument()
    expect(screen.getByText('2 tasks sent')).toBeInTheDocument()
    // A group that all went has no tick box left: nothing in it can go again.
    expect(screen.queryByRole('checkbox', { name: 'Send all the tasks' })).toBeNull()
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    // Nor any line that reads as if nothing went.
    expect(screen.queryByText(/Untick anything/)).toBeNull()
    expect(screen.queryByText('Nothing is ticked to send.')).toBeNull()
  })

  it('shows a failed part with why without a click, and its Try again sends it alone', async () => {
    asWidth(1440)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const why = "HubSpot didn't answer in time."
    const everyKey = [...HUBSPOT_KEYS, ...EMAIL_KEYS]
    const firstTry = sentResult(
      minutesOf(),
      everyKey.filter((key) => key !== TASK_TWO),
      { [TASK_TWO]: why },
      "Sent: 1 task, 1 change and a note on 2 deals in HubSpot, and 3 emails to the team. 1 part didn't go: Try again sends only those.",
    )
    let tries = 0
    const { user, calls } = open({
      send: (keys) => {
        tries += 1
        return Response.json(
          tries === 1
            ? firstTry
            : sentResult(firstTry.minutes, keys, {}, 'Sent: 1 task in HubSpot.'),
        )
      },
    })
    await ready()
    await user.click(mainButton())
    await waitOut()
    expect(
      await screen.findByText(/1 part didn't go: Try again sends only those\./),
    ).toBeInTheDocument()
    expect(screen.getByText('1 to send')).toBeInTheDocument()
    // Its group counts it, and opens by itself: the why shows without a click. The others don't.
    expect(
      screen.getByText(
        "1 of 1 · one per action, on each owner's Tasks page · 1 sent · 1 didn't go",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide the 2 tasks' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Show the 1 change' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    const row = screen.getByText('Send the second layout option').closest('li')
    expect(row).not.toBeNull()
    const failed = within(row as HTMLElement)
    expect(failed.getByText(/Didn't go\./)).toBeInTheDocument()
    expect(failed.getByText(new RegExp(why.slice(0, 20)))).toBeInTheDocument()
    // The failed part stays ticked: the main button would send it too.
    expect(mainButton()).toHaveTextContent('Send to HubSpot')
    await user.click(
      failed.getByRole('button', { name: 'Try again: Send the second layout option' }),
    )
    expect(failed.getByRole('button', { name: 'Undo' })).toHaveFocus()
    await waitOut()
    await waitFor(() => {
      expect(writesTo(calls, '/send')).toHaveLength(2)
    })
    expect(writesTo(calls, '/send')[1]?.body).toEqual({ keys: [TASK_TWO] })
    expect(await screen.findByText('Sent: 1 task in HubSpot.')).toBeInTheDocument()
    // Once it went, its group stays open: nothing folds away under the focus.
    expect(screen.getByRole('button', { name: 'Hide the 2 tasks' })).toBeInTheDocument()
    expect(screen.getByText('2 tasks sent')).toBeInTheDocument()
  })

  it('keeps the focus on Save while the summary saves, and a second Enter sends nothing', async () => {
    asWidth(1440)
    let release: () => void = () => undefined
    const { user, calls } = open({
      summary: (text) =>
        new Promise<Response>((resolve) => {
          release = () => {
            const before = minutesOf()
            const lines = (text ?? '').split('\n')
            resolve(
              Response.json({
                ...before,
                summary: { ...before.summary, lines, by: 'you', can_go_back: true },
              }),
            )
          }
        }),
    })
    await ready()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit the summary' })
    const field = within(dialog).getByLabelText('One point per line')
    await user.clear(field)
    await user.type(field, 'Harbourline needs a second layout.')
    const save = within(dialog).getByRole('button', { name: 'Save changes' })
    save.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(save).toHaveAttribute('aria-disabled', 'true')
    })
    expect(save).not.toBeDisabled()
    expect(save).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(writesTo(calls, '/summary')).toHaveLength(1)

    await act(async () => {
      release()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus()
    })
    expect(writesTo(calls, '/summary')).toHaveLength(1)
  })

  it("edits the summary, and goes back to the AI's", async () => {
    asWidth(1440)
    const { user, calls } = open()
    await ready()
    expect(screen.getByText('Written by AI. Check it before you send it.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit the summary' })
    expect(
      within(dialog).getByText("Goes in every email, after each person's own actions"),
    ).toBeInTheDocument()
    // Nothing to go back to before an edit.
    expect(within(dialog).queryByRole('button', { name: "Back to the AI's summary" })).toBeNull()
    const field = within(dialog).getByLabelText('One point per line')
    expect(field).toHaveValue(minutesOf().summary.lines.join('\n'))
    await user.clear(field)
    await user.type(field, 'Northwind goes to proposal.{Enter}Harbourline needs a second layout.')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(writesTo(calls, '/summary')[0]?.body).toEqual({
        text: 'Northwind goes to proposal.\nHarbourline needs a second layout.',
      })
    })
    expect(await screen.findByText('Edited by you')).toBeInTheDocument()
    expect(screen.getByText('Harbourline needs a second layout.')).toBeInTheDocument()
    // The focus goes back to Edit, not to the top of the page.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus()
    })

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const again = await screen.findByRole('dialog', { name: 'Edit the summary' })
    await user.click(within(again).getByRole('button', { name: "Back to the AI's summary" }))
    await waitFor(() => {
      expect(writesTo(calls, '/summary')[1]?.body).toEqual({ text: null })
    })
    expect(
      await screen.findByText('Written by AI. Check it before you send it.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the points added from the transcript apart, and Edit holds only its own', async () => {
    asWidth(1440)
    const own = minutesOf().summary.lines
    const { user, calls } = open({ minutes: withAdded() })
    await ready()
    const card = screen.getByRole('region', { name: 'Summary' })
    const added = card.querySelector<HTMLElement>('[data-slot="summary-added"]')
    expect(added).not.toBeNull()
    const group = within(added as HTMLElement)
    expect(group.getByRole('heading', { name: 'Added from the transcript' })).toBeInTheDocument()
    expect(group.getByText(SUMMARY_POINT)).toBeInTheDocument()
    // Said once: the summary's own points don't repeat it.
    expect(within(card).getAllByText(SUMMARY_POINT)).toHaveLength(1)

    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit the summary' })
    const field = within(dialog).getByLabelText('One point per line')
    expect(field).toHaveValue(own.join('\n'))
    expect(field).toHaveAccessibleDescription(ADDED_STAY)
    await user.clear(field)
    await user.type(field, 'Northwind goes to proposal.{Enter}Tailspin wants a site walk.')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => {
      expect(writesTo(calls, '/summary')[0]?.body).toEqual({
        text: 'Northwind goes to proposal.\nTailspin wants a site walk.',
      })
    })
    expect(await within(card).findByText('Tailspin wants a site walk.')).toBeInTheDocument()
    // The added point stays, apart, and still once.
    expect(within(card).getAllByText(SUMMARY_POINT)).toHaveLength(1)
    expect(
      within(
        card.querySelector<HTMLElement>('[data-slot="summary-added"]') as HTMLElement,
      ).getByText(SUMMARY_POINT),
    ).toBeInTheDocument()
  })

  it('says an edit came too late once the summary was emailed, and reads the minutes again', async () => {
    asWidth(1440)
    const late = {
      title: 'The summary went out already',
      status: 409,
      detail: "It was emailed to the team, so it can't change now.",
      code: 'minutes_summary_sent',
    }
    const base = minutesOf()
    const server = open({
      minutes: minutesOf({ summary: { ...base.summary, by: 'you', can_go_back: true } }),
      // Emailed from another screen while Edit was open.
      summary: () => {
        const now = server.now()
        server.set({ ...now, ...EMAILED, summary: { ...now.summary, can_go_back: false } })
        return Response.json(late, { status: 409 })
      },
    })
    const { user, calls } = server
    await ready()
    const card = screen.getByRole('region', { name: 'Summary' })
    await user.click(within(card).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit the summary' })
    const field = within(dialog).getByLabelText('One point per line')
    await user.clear(field)
    await user.type(field, 'Northwind goes to proposal.')
    const before = reads(calls)
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(late.detail)
    // Read again: the dialog shows the summary as it stands, with only Cancel.
    await waitFor(() => {
      expect(reads(calls)).toBeGreaterThan(before)
    })
    await waitFor(() => {
      expect(within(dialog).queryByRole('button', { name: 'Save changes' })).toBeNull()
    })
    expect(within(dialog).queryByRole('button', { name: "Back to the AI's summary" })).toBeNull()
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    })
    // What was typed stays, to copy.
    expect(field).toHaveValue('Northwind goes to proposal.')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    // Edit went, so the focus goes to the card's title.
    expect(within(card).queryByRole('button', { name: 'Edit' })).toBeNull()
    await waitFor(() => {
      expect(within(card).getByRole('heading', { name: 'Summary' })).toHaveFocus()
    })
    expect(within(card).getByText('Sent to 3 people at 10:02 am')).toBeInTheDocument()
    expect(writesTo(calls, '/summary')).toHaveLength(1)
  })

  it('says an action ticked done already still gets its task, made and then ticked done', async () => {
    asWidth(1440)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const base = minutesOf()
    const { user } = open({
      minutes: {
        ...base,
        outgoing: {
          ...base.outgoing,
          tasks: base.outgoing.tasks.map((task) =>
            task.key === TASK_ONE ? { ...task, done: true } : task,
          ),
        },
      },
    })
    await ready()
    await user.click(screen.getByRole('button', { name: 'Show the 2 tasks' }))
    const row = screen.getByText('Send the test fit').closest('li')
    expect(row).not.toBeNull()
    expect(within(row as HTMLElement).getByText(DONE_ALREADY)).toBeInTheDocument()
    // Only on the one ticked done.
    expect(screen.getAllByText(DONE_ALREADY)).toHaveLength(1)
    await user.click(mainButton())
    await waitOut()
    expect(await screen.findByText(DONE_ALREADY_SENT)).toBeInTheDocument()
    expect(screen.queryByText(DONE_ALREADY)).toBeNull()
  })

  it('keeps a summary point as it is once the summary was emailed: no Add and no Undo', async () => {
    asWidth(1440)
    const kept = { ...summaryPointOf('added'), id: 'f1000000-0000-4000-8000-000000000005' }
    open({
      minutes: withAdded({
        ...EMAILED,
        findings: [
          ...findingsOf(),
          summaryPointOf(),
          { ...kept, what: 'Saltbush Labs is hiring.' },
        ],
        transcript_source: 'teams',
        transcript_read_at: '2026-12-14T23:10:00Z',
        source_words: 'Live notes and Microsoft Teams transcript',
      }),
    })
    await ready()
    const found = await screen.findByRole('region', { name: 'AI recommends' })
    const point = within(found).getByText(SUMMARY_POINT).closest('li')
    expect(point).not.toBeNull()
    const fresh = within(point as HTMLElement)
    expect(fresh.getByText(POINT_TOO_LATE)).toBeInTheDocument()
    expect(fresh.queryByRole('button', { name: 'Add to the minutes' })).toBeNull()
    expect(fresh.getByRole('button', { name: 'Not now' })).toBeInTheDocument()
    const added = within(found).getByText('Saltbush Labs is hiring.').closest('li')
    expect(added).not.toBeNull()
    expect(within(added as HTMLElement).getByText('Added to the summary')).toBeInTheDocument()
    expect(within(added as HTMLElement).queryByRole('button', { name: /^Undo/ })).toBeNull()
    // The rest still go to What goes out: their Add stays.
    expect(within(found).getAllByRole('button', { name: 'Add to the minutes' })).toHaveLength(2)
  })

  it('says a summary point came too late once the summary was emailed, and keeps the focus', async () => {
    asWidth(1440)
    const late = {
      title: 'The summary went out already',
      status: 409,
      detail: "It was emailed to the team, so it can't change now.",
      code: 'minutes_summary_sent',
    }
    const server = open({
      minutes: minutesOf({
        findings: [summaryPointOf()],
        transcript_source: 'teams',
        transcript_read_at: '2026-12-14T23:10:00Z',
        source_words: 'Live notes and Microsoft Teams transcript',
      }),
      // Emailed from another screen just before Add.
      finding: () => {
        server.set({ ...server.now(), ...EMAILED })
        return Response.json(late, { status: 409 })
      },
    })
    const { user, calls } = server
    await ready()
    const found = await screen.findByRole('region', { name: 'AI recommends' })
    const point = within(found).getByText(SUMMARY_POINT).closest('li')
    expect(point).not.toBeNull()
    const item = within(point as HTMLElement)
    const before = reads(calls)
    await user.click(item.getByRole('button', { name: 'Add to the minutes' }))
    expect(await item.findByRole('alert')).toHaveTextContent(late.detail)
    await waitFor(() => {
      expect(reads(calls)).toBeGreaterThan(before)
    })
    await waitFor(() => {
      expect(item.queryByRole('button', { name: 'Add to the minutes' })).toBeNull()
    })
    // Said once: the refusal says it, so the quiet line doesn't too.
    expect(item.queryByText(POINT_TOO_LATE)).toBeNull()
    // The pressed button went: the focus is on the finding's next one.
    await waitFor(() => {
      expect(item.getByRole('button', { name: 'Not now' })).toHaveFocus()
    })
  })

  it('sends the summary alone: only the emails go', async () => {
    asWidth(1440)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, calls } = open({
      send: (keys) => {
        const result = sentResult(minutesOf(), keys, {}, 'Sent: 3 emails to the team.')
        return Response.json({
          ...result,
          minutes: {
            ...result.minutes,
            summary_sent_at: '2026-12-14T23:02:00Z',
            sent_words: 'Sent to 3 people at 10:02 am',
          },
        })
      },
    })
    await ready()
    const card = screen.getByRole('region', { name: 'Summary' })
    expect(within(card).getByText('Goes to 3 people')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Send the summary' }))
    await waitOut()
    await waitFor(() => {
      expect(writesTo(calls, '/send')[0]?.body).toEqual({ keys: EMAIL_KEYS })
    })
    expect(await within(card).findByText('Sent to 3 people at 10:02 am')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Send the summary' })).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Edit' })).toBeNull()
    // Sent, so nothing is left to check before sending.
    expect(within(card).getByText('Written by AI')).toBeInTheDocument()
    expect(within(card).queryByText(/Check it before you send it/)).toBeNull()
    expect(screen.getByText('Summary sent')).toBeInTheDocument()
    expect(mainButton()).toHaveTextContent('Send to HubSpot')
  })

  it("previews one person's email, and warns when it is unticked", async () => {
    asWidth(1440)
    const { user } = open()
    await ready()
    await user.click(screen.getByRole('button', { name: 'Show the 3 emails' }))
    await user.click(screen.getByRole('checkbox', { name: 'Jo Sample' }))
    await user.click(screen.getByRole('button', { name: "Preview Jo Sample's email" }))
    const dialog = await screen.findByRole('dialog', {
      name: 'Strategy meeting, Tue 15 Dec: your 1 action',
    })
    expect(within(dialog).getByText('Email preview')).toBeInTheDocument()
    expect(within(dialog).getByText("Unticked: this email won't be sent.")).toBeInTheDocument()
    expect(within(dialog).getByText('Hi Jo,')).toBeInTheDocument()
    expect(within(dialog).getByText('Summary of the meeting')).toBeInTheDocument()
    expect(
      within(dialog).getByText('Send the test fit · Northwind fit-out · by Fri 18 Dec'),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('See every action in Contour HQ')).toBeInTheDocument()
    expect(within(dialog).queryByText(/https:/)).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Preview Jo Sample's email" })).toHaveFocus()
    })
  })

  it('shows the earlier meetings, folded, with the actions each agreed', async () => {
    asWidth(1440)
    const { user } = open()
    await ready()
    await user.click(screen.getByRole('tab', { name: /Earlier meetings/ }))
    const earlier = await screen.findByRole('button', { name: /Tue 8 Dec/ })
    expect(earlier).toHaveAttribute('aria-expanded', 'false')
    expect(earlier).toHaveTextContent('4 came · BD this quarter A$18.2M')
    expect(earlier).toHaveTextContent('5 of 7 actions done')
    await user.click(earlier)
    expect(earlier).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByText('Actions agreed')).toBeInTheDocument()
    expect(screen.getByText('Kestrel Health rose A$400K.')).toBeInTheDocument()
    const visit = screen.getByText('Book the site visit').closest('li')
    expect(within(visit as HTMLElement).getByText('Done')).toBeInTheDocument()
    const call = screen.getByText('Call the MD').closest('li')
    expect(within(call as HTMLElement).getByText('Late')).toBeInTheDocument()
  })
})

describe('Minutes on a phone', () => {
  it('puts the Summary first, folds what goes out, and pins the main button', async () => {
    asWidth(390)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, calls } = open()
    const summary = await screen.findByRole('region', { name: 'Summary' })
    const fold = screen.getByRole('button', { name: /What goes out/ })
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(summary.compareDocumentPosition(fold) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(fold).toHaveTextContent('2 tasks, 1 change, 2 notes and 3 emails')
    const bar = screen.getByRole('region', { name: 'Send the minutes' })
    expect(within(bar).getByRole('button', { name: 'Send to HubSpot and the team' })).toBeEnabled()
    // The header keeps Upload; the main button is only in the bar.
    expect(screen.getAllByRole('button', { name: MAIN })).toHaveLength(1)

    await user.click(fold)
    await user.click(screen.getByRole('checkbox', { name: 'Send all the emails' }))
    expect(within(bar).getByRole('button', { name: MAIN })).toHaveTextContent('Send to HubSpot')
    for (const name of ['Send all the tasks', 'Send all the changes', 'Add all the deal notes']) {
      await user.click(screen.getByRole('checkbox', { name }))
    }
    expect(within(bar).getByRole('button', { name: MAIN })).toHaveTextContent('Nothing to send')
    expect(within(bar).getByRole('button', { name: MAIN })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Send all the emails' }))
    expect(within(bar).getByRole('button', { name: MAIN })).toHaveTextContent('Send to the team')
    await user.click(within(bar).getByRole('button', { name: MAIN }))
    expect(within(bar).getByRole('button', { name: 'Undo' })).toHaveFocus()
    await waitOut()
    await waitFor(() => {
      expect(writesTo(calls, '/send')[0]?.body).toEqual({ keys: EMAIL_KEYS })
    })
  })

  it('ticks a single part on a phone, and the group tick follows', async () => {
    asWidth(390)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, calls } = open()
    await user.click(await screen.findByRole('button', { name: /What goes out/ }))
    await user.click(screen.getByRole('button', { name: 'Show the 2 tasks' }))
    await user.click(screen.getByRole('checkbox', { name: 'Send the test fit' }))
    expect(screen.getByRole('checkbox', { name: 'Send all the tasks' })).toHaveAttribute(
      'aria-checked',
      'mixed',
    )
    const bar = screen.getByRole('region', { name: 'Send the minutes' })
    const main = within(bar).getByRole('button', { name: MAIN })
    expect(main).toHaveTextContent('Send to HubSpot and the team')
    await user.click(main)
    await waitOut()
    await waitFor(() => {
      expect(writesTo(calls, '/send')[0]?.body).toEqual({
        keys: [...HUBSPOT_KEYS.filter((key) => key !== TASK_ONE), ...EMAIL_KEYS],
      })
    })
  })

  it('sends the summary alone on a phone too', async () => {
    asWidth(390)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user, calls } = open({
      send: (keys) => {
        const result = sentResult(minutesOf(), keys, {}, 'Sent: 3 emails to the team.')
        return Response.json({
          ...result,
          minutes: { ...result.minutes, sent_words: 'Sent to 3 people at 10:02 am' },
        })
      },
    })
    const card = await screen.findByRole('region', { name: 'Summary' })
    await user.click(within(card).getByRole('button', { name: 'Send the summary' }))
    // The hold is in the card, and the bar's button waits for it.
    expect(within(card).getByRole('button', { name: 'Undo' })).toHaveFocus()
    await waitOut()
    await waitFor(() => {
      expect(writesTo(calls, '/send')[0]?.body).toEqual({ keys: EMAIL_KEYS })
    })
    expect(await within(card).findByText('Sent to 3 people at 10:02 am')).toBeInTheDocument()
    const bar = screen.getByRole('region', { name: 'Send the minutes' })
    expect(within(bar).getByRole('button', { name: MAIN })).toHaveTextContent('Send to HubSpot')
  })

  it("edits the summary and goes back to the AI's on a phone too", async () => {
    asWidth(390)
    const { user, calls } = open()
    const summary = await screen.findByRole('region', { name: 'Summary' })
    await user.click(within(summary).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit the summary' })
    const field = within(dialog).getByLabelText('One point per line')
    await user.clear(field)
    await user.type(field, 'One point.')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await within(summary).findByText('Edited by you')).toBeInTheDocument()
    await user.click(within(summary).getByRole('button', { name: 'Edit' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: "Back to the AI's summary",
      }),
    )
    await waitFor(() => {
      expect(writesTo(calls, '/summary').map((call) => call.body)).toEqual([
        { text: 'One point.' },
        { text: null },
      ])
    })
  })

  it('retries a failed part alone on a phone', async () => {
    asWidth(390)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const failedOnce = sentResult(
      minutesOf(),
      [...HUBSPOT_KEYS, ...EMAIL_KEYS].filter((key) => key !== TASK_ONE),
      { [TASK_ONE]: "HubSpot didn't answer in time." },
    ).minutes
    const { user, calls } = open({ minutes: failedOnce })
    await user.click(await screen.findByRole('button', { name: /What goes out/ }))
    // The group with the part that didn't go is open already.
    expect(screen.getByRole('button', { name: 'Hide the 2 tasks' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await user.click(screen.getByRole('button', { name: 'Try again: Send the test fit' }))
    await waitOut()
    await waitFor(() => {
      expect(writesTo(calls, '/send')[0]?.body).toEqual({ keys: [TASK_ONE] })
    })
  })
})

describe('Minutes for each person and each state', () => {
  it('reads only, for the Join tick alone: no ticks and no buttons', async () => {
    asWidth(1440)
    open({ minutes: minutesOf({ can_send: false }) }, strategyPerson('staff', [JOIN]))
    await ready()
    expect(screen.getByText('Someone who runs the meeting sends these.')).toBeInTheDocument()
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    expect(screen.queryByRole('button', { name: MAIN })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Upload a transcript' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Send the summary' })).toBeNull()
    expect(screen.getByText('Goes to 3 people')).toBeInTheDocument()
    // Who wrote it, without asking a reader to check it before sending.
    expect(screen.getByText('Written by AI')).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Recorded on Teams, Zoom or Google Meet?' }),
    ).toBeNull()
  })

  it('reads only for a Viewer, whatever the server says', async () => {
    asWidth(1440)
    open({}, strategyPerson('viewer', [RUN]))
    await ready()
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    expect(screen.queryByRole('button', { name: MAIN })).toBeNull()
  })

  it('says HubSpot is down, and keeps its parts back while the emails can go', async () => {
    asWidth(1440)
    const words = "HubSpot isn't connected, so this waits. Try again once it is."
    open({ minutes: minutesOf({ outgoing: { ...minutesOf().outgoing, hubspot_words: words } }) })
    await ready()
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Send all the tasks' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Send all the tasks' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    expect(mainButton()).toHaveTextContent('Send to the team')
  })

  it("says why a part can't go, and leaves it unticked", async () => {
    asWidth(1440)
    const minutes = minutesOf()
    const problem = "Not a Contour address, so it isn't sent."
    const { user } = open({
      minutes: {
        ...minutes,
        outgoing: {
          ...minutes.outgoing,
          emails: minutes.outgoing.emails.map((email) =>
            email.key === EMAIL_JO ? { ...email, problem } : email,
          ),
        },
      },
    })
    await ready()
    expect(
      screen.getByText('2 of 2 people · their own actions first, then the summary'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show the 3 emails' }))
    expect(screen.getByText(problem)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Jo Sample' })).toBeDisabled()
  })

  describe('the Summary, when nobody will get it', () => {
    /** The minutes with each email changed. */
    function withEmails(change: (email: Minutes['outgoing']['emails'][number]) => object) {
      const minutes = minutesOf()
      return {
        ...minutes,
        outgoing: {
          ...minutes.outgoing,
          emails: minutes.outgoing.emails.map((email) => ({ ...email, ...change(email) })),
        },
      }
    }
    const goesTo = () => {
      const row = document.querySelector<HTMLElement>('[data-slot="summary-goes-to"]')
      if (!row) throw new Error('no "goes to" row')
      return row
    }
    const NO_CONTOUR = 'Emails go only to Contour addresses, and nobody here has one.'

    it('points at the ticks while someone could get it', async () => {
      asWidth(1440)
      const { user } = open()
      await ready()
      await user.click(screen.getByRole('checkbox', { name: 'Send all the emails' }))
      expect(goesTo()).toHaveTextContent(
        'Nobody will get itTick people under "An email to each person".',
      )
    })

    it('says why when nobody has a Contour address: no ticks to point at', async () => {
      asWidth(1440)
      open({ minutes: withEmails(() => ({ problem: "Not a Contour address, so it isn't sent." })) })
      await ready()
      expect(
        screen.getByText('0 of 0 people · their own actions first, then the summary'),
      ).toBeInTheDocument()
      expect(goesTo()).toHaveTextContent(`Nobody will get it${NO_CONTOUR}`)
      expect(screen.queryByText(/Tick people/)).toBeNull()
    })

    it('says why to a reader too, who has no ticks', async () => {
      asWidth(1440)
      const minutes = withEmails(() => ({ problem: "Not a Contour address, so it isn't sent." }))
      open(
        { minutes: { ...minutes, can_send: false, goes_to: 0 } },
        strategyPerson('staff', [JOIN]),
      )
      await ready()
      expect(goesTo()).toHaveTextContent(`Nobody will get it${NO_CONTOUR}`)
    })

    it('says nobody is there to email when there is no email at all', async () => {
      asWidth(1440)
      const minutes = minutesOf()
      open({ minutes: { ...minutes, outgoing: { ...minutes.outgoing, emails: [] } } })
      await ready()
      expect(goesTo()).toHaveTextContent(
        'Nobody will get itNobody came, owns an action or is picked to get the minutes.',
      )
    })
  })

  it("says AI is off: the summary is code's, and there's nothing to read a transcript", async () => {
    asWidth(1440)
    const note = "AI is off, so these are code's own points. Edit them as you like."
    open({
      minutes: minutesOf({ summary: { ...minutesOf().summary, by: 'code', note } }),
      meeting: (id) => meetingOf(id, { ai_on: false }),
    })
    await ready()
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(screen.queryByText('Written by AI. Check it before you send it.')).toBeNull()
    expect(
      await screen.findByText('AI is off, so there are no recommendations this time.'),
    ).toBeInTheDocument()
  })

  it('says so before the first meeting', async () => {
    asWidth(1440)
    open({ list: meetingListOf({ meetings: [], words: 'No earlier meetings yet.' }) })
    expect(await screen.findByRole('heading', { name: 'No meeting yet' })).toBeInTheDocument()
  })

  it('says the meeting is on now, with the way to it', async () => {
    asWidth(1440)
    open({ minutes: minutesOf({ state: 'open', can_send: false, ended_at: null }) })
    expect(
      await screen.findByRole('heading', { name: 'The meeting is on now' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to the meeting' })).toHaveAttribute(
      'href',
      '/strategy-meeting/meeting',
    )
    expect(screen.getByRole('tab', { name: /Latest · on now/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: MAIN })).toBeNull()
  })

  it('names who owns a task, or no one', async () => {
    asWidth(1440)
    const minutes = minutesOf()
    const { user } = open({
      minutes: {
        ...minutes,
        outgoing: {
          ...minutes.outgoing,
          tasks: minutes.outgoing.tasks.map((task) =>
            task.key === TASK_TWO ? { ...task, owner: null } : task,
          ),
        },
      },
    })
    await ready()
    await user.click(screen.getByRole('button', { name: 'Show the 2 tasks' }))
    expect(document.querySelector(`[data-part="${TASK_TWO}"]`)).toHaveTextContent(
      /Harbourline refit · No owner · by Tue 22 Dec/,
    )
    expect(screen.queryByText(CHRIS.name, { selector: 'li span' })).toBeNull()
  })
})
