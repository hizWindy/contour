/**
 * A head start on each action (PLAN-V38 T6-5, AI task 9): its line on the row, its pop-up, Copy the
 * email, the call prep's link and Send the invite with its 5 seconds, at 390 and 1440px by
 * keyboard alone; then a teammate's free times, no Book tick, AI task 9 off, the Due this week
 * tile, nothing asked of AI as the page opens, a booking that wasn't ticked, and each refusal in
 * plain words. Made-up names only (Sam, Jo, Alex, Lee and Kim Sample).
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import {
  actionId,
  actionsState,
  allActions,
  ALEX,
  FREE_TIMES,
  INVITE_TO,
  NEEDS_TICK,
  PREP_LINK,
  type ActionsState,
  type Refusal,
} from './fixtures'
import ActionsPage from './index'
import {
  BASE,
  changesSent,
  JOIN,
  sam,
  serveActions,
  signedIn,
  type ActionsServer,
} from './test-server'

const PATH = '/strategy-meeting/actions'
const SITE_WALK = 'Book the site walk for January'
const LAYOUT = 'Send the second layout option'
const CFO_CALL = 'Call the CFO about the lease options'
const [FRI, MON] = FREE_TIMES as [(typeof FREE_TIMES)[0], (typeof FREE_TIMES)[0]]
/** What Send the invite does, said to the person who may press it: Calendar's own first line,
 * then the server's words for today's settings. */
const SENDING_DOES =
  'Your Outlook sends the invite, so the client sees your name and replies reach you. The meeting is logged in HubSpot too.'

// The toaster replays what is still on screen: each test starts with none.
afterEach(() => {
  toast.dismiss()
})

/** Sam, under Everyone, so each head start is on screen. */
function openPage(options: ActionsServer = {}, route = `${PATH}?view=everyone`) {
  const server = serveActions(options)
  const rendered = renderWithProviders(<ActionsPage />, { queryClient: server.queryClient, route })
  return { ...server, ...rendered }
}

/** Alex, under Mine: their site walk has the free times, and they have the Book tick. */
function openAsAlex(over: Partial<Omit<ActionsState, 'opened'>> = {}, options: ActionsServer = {}) {
  return openPage(
    {
      signIn: signedIn(ALEX, 'staff', [JOIN, 'calendar.book']),
      state: actionsState({ me: ALEX.id, ...over }),
      ...options,
    },
    PATH,
  )
}

/** What is on screen and not leaving (a leaving row is inert while it fades). */
function live<T extends Element>(found: T[]): T[] {
  return found.filter((element) => !element.closest('[inert]'))
}

function rowOf(what: string): HTMLElement | null {
  const rows = live([...document.querySelectorAll<HTMLElement>('[data-action-row]')])
  return rows.find((row) => within(row).queryByText(what) !== null) ?? null
}

/** A row's head start line, by its words and the action: "Email drafted: Send the ...". */
async function lineOf(label: string, what: string): Promise<HTMLElement> {
  return waitFor(() => {
    const found = live(screen.queryAllByRole('button', { name: `${label}: ${what}` }))[0]
    expect(found).toBeDefined()
    return found
  })
}

/** Presses Tab (or Shift+Tab, `back`) until `target` has the focus, as a keyboard reaches it. */
async function tabTo(user: UserEvent, target: HTMLElement, most = 40, back = false): Promise<void> {
  for (let presses = 0; presses < most && document.activeElement !== target; presses += 1) {
    await user.tab({ shift: back })
  }
  expect(document.activeElement).toBe(target)
}

/** Opens a head start from its line by keyboard: Tab to it, then Enter. */
async function openByKeyboard(user: UserEvent, line: HTMLElement, what: string) {
  await tabTo(user, line)
  await user.keyboard('{Enter}')
  return screen.findByRole('dialog', { name: what })
}

/** The 5 seconds, and more, run on the fake clock. */
async function waitOut(ms = 5000): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The Close at the foot, beside the Navy button (the dialog's X is named Close too). */
function footClose(pop: HTMLElement): HTMLElement {
  const foot = pop.querySelector<HTMLElement>('[data-slot="head-start-actions"]')
  expect(foot).not.toBeNull()
  return within(foot as HTMLElement).getByRole('button', { name: 'Close' })
}

function invites(calls: readonly Call[]): Call[] {
  return calls.filter((call) => call.method === 'POST' && call.path.endsWith('/invite'))
}

/** A refusal of Send the invite, as Calendar or the server words it. */
function refusal(status: number, code: string, title: string, detail: string): Refusal {
  return { status, code, title, detail }
}

describe.each([390, 1440])('at %ipx, by keyboard alone', (width) => {
  beforeEach(() => {
    asWidth(width)
  })

  it("opens the email AI drafted, with AI's mark, and copies it without sending anything", async () => {
    const { calls, user } = openPage()
    const line = await lineOf('Email drafted', LAYOUT)
    expect(line).toHaveTextContent('Email drafted')
    const pop = await openByKeyboard(user, line, LAYOUT)
    expect(within(pop).getByText('Email drafted by AI')).toBeInTheDocument()
    expect(within(pop).getByText('Northwind · Jo Sample · due Sat 19 Dec')).toBeInTheDocument()
    expect(within(pop).getByText('Lee Sample')).toBeInTheDocument()
    expect(within(pop).getByText('The second layout option')).toBeInTheDocument()
    expect(within(pop).getByText(/It keeps the open plan on level 3/)).toBeInTheDocument()
    expect(within(pop).getByText('Written by AI. Check it before you send it.')).toBeInTheDocument()

    // Copying is the next step: the focus starts there.
    const copy = within(pop).getByRole('button', { name: 'Copy the email' })
    await waitFor(() => {
      expect(copy).toHaveFocus()
    })
    await user.keyboard('{Enter}')
    expect(await within(pop).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(
      'Subject: The second layout option\n\nHi Lee,\n\nAs agreed on 16 Dec, the second layout option is attached. It keeps the open plan on level 3 and moves the meeting rooms to the core.\n\nKind regards,',
    )

    // Esc closes it, and the focus goes back to its line. Contour HQ sent nothing.
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: LAYOUT })).toBeNull()
    })
    await waitFor(() => {
      expect(line).toHaveFocus()
    })
    expect(changesSent(calls)).toEqual([])
  })

  it('opens the call prep AI wrote, with the way to the full call prep', async () => {
    const { user } = openPage()
    const pop = await openByKeyboard(user, await lineOf('Call prep ready', CFO_CALL), CFO_CALL)
    expect(within(pop).getByText('Call prep by AI')).toBeInTheDocument()
    expect(within(pop).getByText('Open with')).toBeInTheDocument()
    expect(within(pop).getByText(/board would pick a lease option/)).toBeInTheDocument()
    expect(within(pop).getByText('Ask')).toBeInTheDocument()
    expect(within(pop).getByText('Have ready')).toBeInTheDocument()
    expect(
      within(pop).getByText('From the 9 Dec meeting and the last call note.'),
    ).toBeInTheDocument()
    expect(within(pop).getByText('Written by AI. Check it before you use it.')).toBeInTheDocument()
    const link = within(pop).getByRole('link', { name: 'Open the full call prep' })
    expect(link).toHaveAttribute('href', PREP_LINK)
    await waitFor(() => {
      expect(link).toHaveFocus()
    })
  })

  it('sends the invite after 5 seconds: the action is done, and its row leaves', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { calls, user } = openAsAlex()
    const line = await lineOf('3 free times to book', SITE_WALK)
    const pop = await openByKeyboard(user, line, SITE_WALK)
    expect(within(pop).getByText('Free times found by AI')).toBeInTheDocument()
    expect(within(pop).getByText('Free in your Outlook')).toBeInTheDocument()
    expect(
      within(pop).getByText(
        `The invite goes to their COO, ${INVITE_TO}: a 1-hour site walk at their Melbourne office. Sending it marks the action done.`,
      ),
    ).toBeInTheDocument()
    // What sending really does: it books as Calendar's booking card does.
    expect(within(pop).getByText(SENDING_DOES)).toBeInTheDocument()
    expect(within(pop).getByText('Written by AI. Check it before you send it.')).toBeInTheDocument()

    // The first free time is picked, and has the focus. The arrows move it, Space picks.
    const first = within(pop).getByRole('radio', { name: FRI.label })
    await waitFor(() => {
      expect(first).toHaveFocus()
    })
    expect(first).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('{ArrowDown}')
    await user.keyboard(' ')
    expect(within(pop).getByRole('radio', { name: MON.label })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    // Send the invite: 5 seconds with Undo, which takes the focus, and nothing sent yet.
    await tabTo(user, within(pop).getByRole('button', { name: 'Send the invite' }), 10)
    await user.keyboard('{Enter}')
    expect(within(pop).getByRole('button', { name: 'Undo' })).toHaveFocus()
    expect(
      within(pop).getAllByText('Sending the invite in 5 s. Nothing has been sent yet.').length,
    ).toBeGreaterThan(0)
    expect(invites(calls)).toEqual([])
    await waitOut()

    await waitFor(() => {
      expect(changesSent(calls)).toEqual([`POST /${actionId(7)}/invite`])
    })
    expect(invites(calls)[0]?.body).toEqual({ starts_at: MON.starts_at })
    expect(await screen.findByText(`Invite sent: ${SITE_WALK}`)).toBeInTheDocument()
    expect(
      await screen.findByText(
        `Booked for ${MON.label}, and the invite went to ${INVITE_TO}. Done, and its HubSpot task too.`,
      ),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: SITE_WALK })).toBeNull()
    })
    await waitFor(() => {
      expect(rowOf(SITE_WALK)).toBeNull()
    })
    // No row is left on Alex's To do now: the focus goes to its tab.
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /To do now/ })).toHaveFocus()
    })
  })

  it('sends nothing after Undo, and the focus is back on Send the invite', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { calls, user } = openAsAlex()
    const pop = await openByKeyboard(
      user,
      await lineOf('3 free times to book', SITE_WALK),
      SITE_WALK,
    )
    const send = within(pop).getByRole('button', { name: 'Send the invite' })
    await tabTo(user, send, 10)
    await user.keyboard('{Enter}')
    const undo = within(pop).getByRole('button', { name: 'Undo' })
    expect(undo).toHaveFocus()
    // Undo takes no press in its first 400ms: a double Enter sends once.
    await waitOut(600)
    await user.keyboard('{Enter}')
    await waitOut(6000)
    expect(invites(calls)).toEqual([])
    expect(within(pop).getByRole('button', { name: 'Send the invite' })).toHaveFocus()
    expect(within(pop).getByText('Nothing was sent.')).toBeInTheDocument()
    expect(rowOf(SITE_WALK)).not.toBeNull()
  })
})

describe('every state', () => {
  beforeEach(() => {
    asWidth(1440)
  })

  it('shows each head start in the server words, and counts them on the Due this week tile', async () => {
    openPage()
    expect(await lineOf('Email drafted', LAYOUT)).toHaveTextContent('Email drafted')
    expect(await lineOf('Call prep ready', CFO_CALL)).toHaveTextContent('Call prep ready')
    expect(await lineOf('3 free times to book', SITE_WALK)).toHaveTextContent(
      '3 free times to book',
    )
    const week = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-tile="week"]')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(
      within(week).getByText('2 due tomorrow, Fri 18 Dec. AI has a head start on 2.'),
    ).toBeInTheDocument()
  })

  it('asks AI, Outlook and HubSpot for nothing as the page opens', async () => {
    const { calls } = openPage()
    await lineOf('Email drafted', LAYOUT)
    await waitFor(() => {
      expect(calls.some((call) => call.path === `${BASE}/check`)).toBe(true)
    })
    // Only the reads, and the task check of the page itself.
    expect(calls.filter((call) => call.method !== 'GET' && call.path !== `${BASE}/check`)).toEqual(
      [],
    )
    expect(calls.some((call) => /invite|head/.test(call.path))).toBe(false)
  })

  it('has no head start line and no gap with AI task 9 off', async () => {
    openPage({ state: actionsState({ headStartsOn: false }) })
    const row = await waitFor(() => {
      const found = rowOf(LAYOUT)
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(
      screen.queryByRole('button', { name: /Email drafted|Call prep ready|free times/ }),
    ).toBeNull()
    expect(row.querySelector('[data-part="lines"]')).toBeNull()
    const week = document.querySelector<HTMLElement>('[data-tile="week"]')
    expect(week).not.toBeNull()
    expect(within(week as HTMLElement).getByText('2 due tomorrow, Fri 18 Dec.')).toBeInTheDocument()
  })

  it('lets a teammate read the free times, and says only the owner can send the invite', async () => {
    const { user } = openPage()
    await user.click(await lineOf('3 free times to book', SITE_WALK))
    const pop = await screen.findByRole('dialog', { name: SITE_WALK })
    expect(within(pop).getByText("Free in Alex's Outlook")).toBeInTheDocument()
    for (const slot of FREE_TIMES) expect(within(pop).getByText(slot.label)).toBeInTheDocument()
    expect(within(pop).queryAllByRole('radio')).toHaveLength(0)
    expect(
      within(pop).getByText('Only Alex can send it, from their own Outlook.'),
    ).toBeInTheDocument()
    expect(within(pop).queryByRole('button', { name: 'Send the invite' })).toBeNull()
    expect(within(pop).queryByText(SENDING_DOES)).toBeNull()
    // Nothing else to do: the focus starts on Close.
    const close = footClose(pop)
    await waitFor(() => {
      expect(close).toHaveFocus()
    })
  })

  it("says why an owner without the Book tick can't send it", async () => {
    const { user } = openAsAlex({ books: false })
    await user.click(await lineOf('3 free times to book', SITE_WALK))
    const pop = await screen.findByRole('dialog', { name: SITE_WALK })
    expect(within(pop).getByText(NEEDS_TICK)).toBeInTheDocument()
    expect(within(pop).queryByRole('button', { name: 'Send the invite' })).toBeNull()
    expect(within(pop).queryByText(SENDING_DOES)).toBeNull()
  })

  it('has no call prep link for someone who may not open it', async () => {
    const rows = allActions().map((one) =>
      one.id === actionId(3) && one.head_start?.call
        ? {
            ...one,
            head_start: { ...one.head_start, call: { ...one.head_start.call, prep_link: null } },
          }
        : one,
    )
    const { user } = openPage({ state: actionsState({ rows }) })
    await user.click(await lineOf('Call prep ready', CFO_CALL))
    const pop = await screen.findByRole('dialog', { name: CFO_CALL })
    expect(within(pop).queryByRole('link')).toBeNull()
    expect(within(pop).getByText(/board would pick a lease option/)).toBeInTheDocument()
  })

  it('says a booked meeting whose tick was refused, and keeps the row', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = openAsAlex({}, { inviteNotTicked: true })
    await user.click(await lineOf('3 free times to book', SITE_WALK))
    const pop = await screen.findByRole('dialog', { name: SITE_WALK })
    await user.click(within(pop).getByRole('button', { name: 'Send the invite' }))
    await waitOut()
    expect(await screen.findByText(`Invite sent: ${SITE_WALK}`)).toBeInTheDocument()
    expect(
      await screen.findByText(
        `Booked for ${FRI.label}, and the invite went to ${INVITE_TO}. Sending to HubSpot is off for now, so the action wasn't ticked. An admin can switch it on.`,
      ),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: SITE_WALK })).toBeNull()
    })
    const row = rowOf(SITE_WALK) as HTMLElement
    expect(
      within(row).getByText(`Booked for ${FRI.label}. The action isn't ticked yet.`),
    ).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: /free times/ })).toBeNull()
    // Its line is gone: the focus goes to the row's own tick, which finishes it.
    await waitFor(() => {
      expect(within(row).getByRole('checkbox', { name: `Done: ${SITE_WALK}` })).toHaveFocus()
    })
  })

  it('undoes on Esc in the 5 seconds, and nothing closes it while Calendar books', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let answer: () => void = () => undefined
    const wait = new Promise<void>((settle) => {
      answer = settle
    })
    const { calls, user } = openAsAlex({}, { inviteWait: wait })
    await user.click(await lineOf('3 free times to book', SITE_WALK))
    const pop = await screen.findByRole('dialog', { name: SITE_WALK })

    await user.click(within(pop).getByRole('button', { name: 'Send the invite' }))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: SITE_WALK })).toBeInTheDocument()
    await waitOut(6000)
    expect(invites(calls)).toEqual([])

    await user.click(within(pop).getByRole('button', { name: 'Send the invite' }))
    await waitOut()
    const sending = await within(pop).findByRole('button', { name: 'Sending the invite.' })
    expect(sending).toHaveFocus()
    expect(sending).toHaveAttribute('aria-disabled', 'true')
    // Esc, and a second press, do nothing while it books; the close button is gone.
    await user.keyboard('{Escape}')
    await user.click(sending)
    expect(screen.getByRole('dialog', { name: SITE_WALK })).toBeInTheDocument()
    expect(within(pop).queryByRole('button', { name: 'Close' })).toBeNull()
    expect(invites(calls)).toHaveLength(1)
    answer()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: SITE_WALK })).toBeNull()
    })
  })

  it('sends nothing when the pop-up closes in the 5 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { calls, user } = openAsAlex()
    await user.click(await lineOf('3 free times to book', SITE_WALK))
    const pop = await screen.findByRole('dialog', { name: SITE_WALK })
    await user.click(within(pop).getByRole('button', { name: 'Send the invite' }))
    // The X at the top closes it, in the 5 seconds.
    await user.click(within(pop).getAllByRole('button', { name: 'Close' })[0])
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: SITE_WALK })).toBeNull()
    })
    await waitOut(6000)
    expect(invites(calls)).toEqual([])
  })

  it.each([
    {
      name: 'a time taken since, and another time may go',
      refused: refusal(
        409,
        'time_taken',
        'That time is taken',
        'You have a meeting booked at that time now. Pick another time.',
      ),
      next: 'Send the invite',
    },
    {
      name: 'Outlook asking for a new sign-in, with Open Calendar',
      refused: refusal(
        409,
        'outlook_reconnect',
        'Outlook needs reconnecting',
        'Microsoft no longer accepts the saved sign-in. Connect your Outlook calendar again.',
      ),
      next: 'Open Calendar',
    },
    {
      name: 'an invite that is not yours, with only Close',
      refused: refusal(
        403,
        'not_your_invite',
        'Not your invite',
        'Only Alex can send this invite, from their own Outlook.',
      ),
      next: null,
    },
  ])('says $name in plain words, never a code', async ({ refused, next }) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = openAsAlex(
      {},
      { refuse: (_id, change) => (change === 'invite' ? refused : null) },
    )
    await user.click(await lineOf('3 free times to book', SITE_WALK))
    const pop = await screen.findByRole('dialog', { name: SITE_WALK })
    await user.click(within(pop).getByRole('button', { name: 'Send the invite' }))
    await waitOut()
    const box = await within(pop).findByRole('alert')
    expect(box).toHaveTextContent(`${refused.title}. ${refused.detail}`)
    expect(pop).not.toHaveTextContent(refused.code)
    if (next === 'Open Calendar') {
      expect(within(pop).getByRole('link', { name: 'Open Calendar' })).toHaveAttribute(
        'href',
        '/calendar',
      )
      expect(within(pop).queryByRole('button', { name: 'Send the invite' })).toBeNull()
    } else if (next === 'Send the invite') {
      // The times may have changed: another one is picked, and the refusal goes.
      const picked = within(pop).getByRole('radio', { name: FRI.label })
      await waitFor(() => {
        expect(picked).toHaveFocus()
      })
      await user.click(within(pop).getByRole('radio', { name: MON.label }))
      expect(within(pop).queryByRole('alert')).toBeNull()
      expect(within(pop).getByRole('button', { name: 'Send the invite' })).toBeInTheDocument()
    } else {
      expect(within(pop).queryByRole('button', { name: /Send the invite|Try again/ })).toBeNull()
      const close = footClose(pop)
      await waitFor(() => {
        expect(close).toHaveFocus()
      })
    }
    expect(rowOf(SITE_WALK)).not.toBeNull()
  })

  it("tries again at once when Outlook didn't answer, and books once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let refusals = 1
    const unsure = refusal(
      503,
      'outlook_unsure',
      "Outlook didn't answer in time",
      "Outlook didn't answer in time. Send it again: it can't be booked twice.",
    )
    const { calls, user } = openAsAlex(
      {},
      {
        refuse: (_id, change) => {
          if (change !== 'invite' || refusals === 0) return null
          refusals -= 1
          return unsure
        },
      },
    )
    await user.click(await lineOf('3 free times to book', SITE_WALK))
    const pop = await screen.findByRole('dialog', { name: SITE_WALK })
    await user.click(within(pop).getByRole('button', { name: 'Send the invite' }))
    await waitOut()
    expect(await within(pop).findByRole('alert')).toHaveTextContent(unsure.detail)
    const again = within(pop).getByRole('button', { name: 'Try again' })
    await waitFor(() => {
      expect(again).toHaveFocus()
    })
    await user.keyboard('{Enter}')
    // At once: it was confirmed already.
    await waitFor(() => {
      expect(invites(calls)).toHaveLength(2)
    })
    expect(invites(calls)[1]?.body).toEqual({ starts_at: FRI.starts_at })
    expect(await screen.findByText(`Invite sent: ${SITE_WALK}`)).toBeInTheDocument()
  })

  it('keeps the head starts to open actions, and a Viewer reads them', async () => {
    openPage({ signIn: sam('viewer') })
    expect(await lineOf('Email drafted', LAYOUT)).toBeInTheDocument()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })
})
