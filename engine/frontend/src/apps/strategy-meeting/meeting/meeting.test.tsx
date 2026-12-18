/**
 * The meeting screen (PLAN-V38 T4-3, choices 7 and 23 to 25), at a phone's 390px, a laptop's
 * 1366px and a meeting room's 1920px: "Last meeting's actions" as the first step, moving by the
 * keys and by touch, Talk and typing, "Nothing to discuss", the network dropping and coming back,
 * and Esc's question. Then, once each: starting from a link, the meeting already open, AI's
 * proposals and an owner AI isn't sure of, AI off, a Viewer, and ending.
 *
 * A fake server (`./serve.ts`) with a made-up meeting (`./fixtures.ts`): Jo Sample, Northwind.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import type { Feature } from '@/auth/can'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { MEETING_PATH, MINUTES_PATH, STRATEGY_MEETING_PATH } from '../names'
import { strategyPerson } from '../now-fixtures'
import { START_MEETING_STATE } from '../start-meeting'
import {
  CHRIS,
  IN_THE_MEETING,
  itemAt,
  JO,
  keptNote,
  meeting,
  MEETING_ID,
  meetingUnderWay,
  noMeeting,
  unsureNote,
} from './fixtures'
import MeetingPage from './index'
import {
  CURRENT_PATH,
  MEETINGS_PATH,
  serveMeeting,
  type FakeMeetingServer,
  type ServeOptions,
} from './serve'

const RUN: Feature = 'strategy_meeting.run'
const ONE = `${MEETINGS_PATH}/${MEETING_ID}`
const STEP = `PUT ${ONE}/step`
const NOTES = `POST ${ONE}/notes`
const END = `POST ${ONE}/end`
const START = `POST ${MEETINGS_PATH}`

const NORTHWIND = itemAt(1)
const HARBOURSIDE = itemAt(3)

/** Where the router is, and whether a state came with it. */
function Where() {
  const location = useLocation()
  return (
    <p data-testid="where">
      {location.pathname}
      {location.state ? ' with a state' : ''}
    </p>
  )
}

function serve(
  start = meeting(),
  features: Feature[] = [RUN],
  options: ServeOptions = {},
): FakeMeetingServer {
  return serveMeeting(strategyPerson('staff', features), { meeting: start, can_run: true }, options)
}

function open(server: FakeMeetingServer, state: unknown = null) {
  return renderWithProviders(
    <>
      <Routes>
        <Route path={MEETING_PATH} element={<MeetingPage />} />
        <Route path={MINUTES_PATH} element={<p>The Minutes page</p>} />
        <Route path={STRATEGY_MEETING_PATH} element={<p>The Key projects page</p>} />
      </Routes>
      <Where />
    </>,
    { queryClient: server.queryClient, initialEntries: [{ pathname: MEETING_PATH, state }] },
  )
}

/** What was sent to one route, as "METHOD /path", oldest first. */
function sent(server: FakeMeetingServer, route: string): Record<string, unknown>[] {
  return server.calls
    .filter((call) => `${call.method} ${call.path}` === route)
    .map((call) => call.body as Record<string, unknown>)
}

/** The project or step on screen: the page's h2 with its name. */
async function showing(name: string): Promise<HTMLElement> {
  return screen.findByRole('heading', { level: 2, name })
}

function where(): string {
  return screen.getByTestId('where').textContent
}

/** Everything this browser keeps, as one string. */
function stored(): string {
  const storage = window.localStorage
  return Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index)
    return key === null ? '' : `${key}=${storage.getItem(key) ?? ''}`
  }).join('\n')
}

beforeEach(() => {
  window.localStorage.clear()
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(IN_THE_MEETING) })
})

describe.each([390, 1366, 1920])('at %ipx', (width) => {
  const wide = width >= 1280
  beforeEach(() => {
    asWidth(width)
  })

  it("opens on Last meeting's actions: what was promised, with HubSpot's ticks", async () => {
    const server = serve()
    open(server)
    const last = await showing("Last meeting's actions")
    const step = last.closest('section') as HTMLElement
    expect(within(step).getByText('Agreed on Tue 15 Dec · 5 of 7 done')).toBeInTheDocument()
    const lines = within(step).getAllByRole('listitem')
    expect(lines).toHaveLength(7)
    expect(lines[0]).toHaveTextContent('DoneSend Northwind the cost planJo · due 18 Dec')
    // Due on Saturday, before the meeting, and still open: late. Next year's is open, not late.
    expect(lines[3]).toHaveTextContent('LateChase the landlord at Contoso Freight')
    expect(lines[5]).toHaveTextContent('OpenDraft the Woodgrove proposal')

    // The top bar: the meeting's day, when it started and its clock, and how far it has got.
    expect(
      screen.getByRole('heading', { level: 1, name: 'Strategy meeting · Tue 22 Dec' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Started 9:00 am/)).toHaveTextContent(/Started 9:00 am·30:0\d/)
    expect(screen.getByText('0 of 18 discussed · 0 actions')).toBeInTheDocument()
    // The foot: the first step of 19, nothing before it, and the first project next.
    expect(screen.getByText('1 of 19')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next: Northwind Logistics' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Nothing to discuss' })).toBeNull()

    if (wide) {
      // Three columns: the agenda, the step, and So far.
      const agenda = screen.getByRole('navigation', { name: 'Agenda' })
      const first = within(agenda).getByRole('button', { name: /Last meeting's actions/ })
      expect(first).toHaveAttribute('aria-current', 'step')
      expect(first).toHaveTextContent('2 open')
      const groups = within(agenda).getAllByRole('heading', { level: 3 })
      expect(groups.map((group) => group.textContent)).toEqual([
        "Last meeting's actions",
        'Talk about these first',
        'BD this quarter',
        'BD next quarter',
        'BD focus follow-up',
        'CR contract this quarter',
        'CR contract next quarter',
      ])
      expect(within(agenda).getByRole('button', { name: /Northwind Logistics/ })).toHaveTextContent(
        'A$2.4M',
      )
      const soFar = screen.getByRole('complementary', { name: 'So far' })
      expect(
        within(soFar).getByText('Nothing goes to HubSpot until you check the minutes and send.'),
      ).toBeInTheDocument()
    } else {
      // Under 1280px they open from the top bar.
      expect(screen.queryByRole('navigation', { name: 'Agenda' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Agenda' })).toHaveAttribute(
        'aria-haspopup',
        'dialog',
      )
      expect(screen.getByRole('button', { name: 'So far' })).toBeInTheDocument()
    }
    // Opening the screen moves nothing.
    expect(sent(server, STEP)).toEqual([])
  })

  it('moves with → and ←, and Next marks the project discussed', async () => {
    const server = serve()
    const { user } = open(server)
    await showing("Last meeting's actions")

    await user.keyboard('{ArrowRight}')
    const northwind = await showing('Northwind Logistics')
    expect(screen.getByText('2 of 19')).toBeInTheDocument()
    expect(
      within(northwind.closest('section') as HTMLElement).getByText('A$2.4M'),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(sent(server, STEP)).toEqual([{ at_step: 1 }])
    })

    await user.keyboard('{ArrowRight}')
    await showing('Contoso Freight')
    await waitFor(() => {
      expect(sent(server, STEP).at(-1)).toEqual({
        at_step: 2,
        project_id: NORTHWIND.project_id,
        mark: 'discussed',
      })
    })
    expect(await screen.findByText('1 of 18 discussed · 0 actions')).toBeInTheDocument()

    // Back is only a move: Northwind stays discussed, and isn't marked again.
    await user.keyboard('{ArrowLeft}')
    await showing('Northwind Logistics')
    await waitFor(() => {
      expect(sent(server, STEP).at(-1)).toEqual({ at_step: 1 })
    })
    expect(screen.getByText('1 of 18 discussed · 0 actions')).toBeInTheDocument()
    expect(server.now().meeting?.at_step).toBe(1)

    // The keys wait while someone types: ← in the box moves along the words, not the meeting.
    if (wide) {
      const box = screen.getByRole('textbox', { name: 'Type what was agreed' })
      await user.type(box, 'Jo calls')
      await user.keyboard('{ArrowLeft}')
      expect(
        screen.getByRole('heading', { level: 2, name: 'Northwind Logistics' }),
      ).toBeInTheDocument()
      expect(sent(server, STEP)).toHaveLength(3)
    }
  })

  it('moves by touch: Next, Previous and a line of the agenda', async () => {
    const server = serve()
    const { user } = open(server)
    await showing("Last meeting's actions")
    const tap = async (target: HTMLElement): Promise<void> => {
      await user.pointer([{ keys: '[TouchA]', target }])
    }

    await tap(screen.getByRole('button', { name: 'Next: Northwind Logistics' }))
    await showing('Northwind Logistics')
    await tap(screen.getByRole('button', { name: 'Next: Contoso Freight' }))
    await showing('Contoso Freight')
    await tap(screen.getByRole('button', { name: 'Previous' }))
    await showing('Northwind Logistics')

    // A line of the agenda goes straight to its project, with no mark.
    if (!wide) await tap(screen.getByRole('button', { name: 'Agenda' }))
    const agenda = wide
      ? screen.getByRole('navigation', { name: 'Agenda' })
      : await screen.findByRole('dialog', { name: 'Agenda' })
    await tap(within(agenda).getByRole('button', { name: /Harbourside Partners/ }))
    await showing('Harbourside Partners')
    if (!wide) {
      // The panel closes as the line is chosen.
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Agenda' })).toBeNull()
      })
    }
    expect(screen.getByText('4 of 19')).toBeInTheDocument()
    await waitFor(() => {
      expect(sent(server, STEP).at(-1)).toEqual({ at_step: 3 })
    })
    // Northwind was discussed on the way (Next), and only once.
    expect(sent(server, STEP).filter((body) => body.mark === 'discussed')).toEqual([
      { at_step: 2, project_id: NORTHWIND.project_id, mark: 'discussed' },
    ])
  })

  it('"Nothing to discuss" moves on without the discussed mark', async () => {
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    await showing('Northwind Logistics')

    await user.click(screen.getByRole('button', { name: 'Nothing to discuss' }))
    await showing('Contoso Freight')
    await waitFor(() => {
      expect(sent(server, STEP)).toEqual([
        { at_step: 2, project_id: NORTHWIND.project_id, mark: 'nothing_to_discuss' },
      ])
    })
    // Not counted as discussed.
    expect(screen.getByText('0 of 18 discussed · 0 actions')).toBeInTheDocument()
    expect(server.now().meeting?.items[0]).toMatchObject({
      discussed: false,
      nothing_to_discuss: true,
    })
    if (wide) {
      const agenda = screen.getByRole('navigation', { name: 'Agenda' })
      expect(
        within(agenda).getByRole('button', { name: /Northwind Logistics/ }),
      ).toHaveAccessibleName('Nothing to discuss: Northwind Logistics A$2.4M')
      expect(screen.getByRole('complementary', { name: 'So far' })).toHaveTextContent(
        '1 with nothing to discuss',
      )
    }
  })

  it('types what was agreed: Enter saves the note, and AI’s proposals go in with one press', async () => {
    // The Admin picked typing: the card says to type it.
    const server = serve(meeting({ at_step: 3, voice_tool: 'typing' }))
    const { user } = open(server)
    await showing('Harbourside Partners')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    expect(card).toHaveTextContent(
      'Type it the way you would in the room. AI turns it into actions and HubSpot changes for you to check.',
    )
    const box = within(card).getByRole('textbox', { name: 'Type what was agreed' })
    expect(box).toHaveAttribute('placeholder', 'For example: Jo sends the layout by Friday')

    // An empty note says what to do, and sends nothing.
    await user.click(within(card).getByRole('button', { name: 'Add' }))
    expect(within(card).getByText('Say what is to be done.')).toBeInTheDocument()
    expect(sent(server, NOTES)).toEqual([])

    await user.type(box, 'Chris sends two reception options by the 15th{Enter}')
    expect(box).toHaveValue('')
    const heard = await within(card).findByText('AI heard:')
    const note = heard.closest('[data-slot="meeting-note"]') as HTMLElement
    expect(note).toHaveTextContent('“Chris sends two reception options by the 15th”')
    expect(within(note).getByText('Send two reception options')).toBeInTheDocument()
    expect(within(note).getByText('Value: A$1,950,000 → A$2,350,000')).toBeInTheDocument()
    expect(within(note).getByText('Written by AI')).toBeInTheDocument()
    const [saved] = sent(server, NOTES)
    expect(saved).toEqual({
      client_key: expect.stringMatching(/^n-[\da-f-]{36}$/) as string,
      body: 'Chris sends two reception options by the 15th',
      project_id: HARBOURSIDE.project_id,
    })

    await user.click(within(note).getByRole('button', { name: 'Add both' }))
    const agreed = await within(card).findByRole('region', {
      name: 'Agreed for Harbourside Partners',
    })
    expect(agreed).toHaveTextContent('Send two reception options')
    expect(agreed).toHaveTextContent('Chris · Fri 15 Jan 2027')
    expect(agreed).toHaveTextContent('Value: A$1,950,000 → A$2,350,000')
    expect(
      sent(server, `POST ${ONE}/notes/${server.now().meeting?.notes[0]?.id ?? ''}/add`),
    ).toEqual([
      {
        picks: [{ key: 'a1', owner_id: CHRIS.id, due_on: '2027-01-15' }, { key: 'c1' }],
      },
    ])
    expect(screen.getByText('0 of 18 discussed · 1 action')).toBeInTheDocument()
    expect(within(card).queryByText('AI heard:')).toBeNull()
  })

  it('Talk: V starts it, and what it heard becomes a note', async () => {
    const mic = new FakeMic()
    mic.install()
    // The Strategy meeting's tick alone: the meeting says which voice tool Talk uses.
    const server = serve(meeting({ at_step: 1, voice_tool: 'browser_service' }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    // Talk is there, pinned at the bottom under 1024px, and nothing asked Companies for it.
    const talk = await screen.findByRole('button', { name: 'Talk' })
    expect(server.calls.filter((call) => call.path.includes('/companies/'))).toEqual([])
    expect(talk).toHaveAttribute('aria-keyshortcuts', 'V')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    expect(card).toHaveTextContent('Say it or type it the way you would in the room.')
    if (wide) {
      expect(card).toContainElement(talk)
    } else {
      expect(card).not.toContainElement(talk)
      expect(talk.closest('[data-slot="meeting-talk-bar"]')).not.toBeNull()
    }

    await user.keyboard('v')
    expect(
      await screen.findByRole('button', { name: 'Listening… tap to stop' }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(mic.recognitions.length).toBeGreaterThan(0)
    })
    act(() => {
      mic.recognitions.at(-1)?.result('Jo sends the layout by Friday')
    })
    expect(await screen.findByText('Jo sends the layout by Friday')).toBeInTheDocument()

    // V again: the words become a note on the project Talk started on, as if typed.
    await user.keyboard('v')
    await waitFor(() => {
      expect(sent(server, NOTES)).toEqual([
        {
          client_key: expect.stringMatching(/^n-/) as string,
          body: 'Jo sends the layout by Friday',
          project_id: NORTHWIND.project_id,
        },
      ])
    })
    expect(await within(card).findByText('AI heard:')).toBeInTheDocument()
    await waitFor(() => {
      expect(mic.live()).toBe(0)
    })
    expect(screen.getByRole('button', { name: 'Talk' })).toBeEnabled()
  })

  it('keeps a note through a dropped network, and sends it with the same key when it is back', async () => {
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    const card = screen.getByRole('region', { name: 'What did we agree?' })

    server.setOnline(false)
    await user.type(
      within(card).getByRole('textbox', { name: 'Type what was agreed' }),
      'Jo calls the CFO on Monday{Enter}',
    )
    expect(
      await within(card).findByText("Saved here. It will send when you're back online."),
    ).toBeInTheDocument()
    expect(within(card).getByText('“Jo calls the CFO on Monday”')).toBeInTheDocument()
    // Kept in the browser, so a reload or a closed tab loses nothing.
    expect(stored()).toContain('Jo calls the CFO on Monday')

    // A move while offline shows at once, and waits too.
    await user.click(screen.getByRole('button', { name: 'Next: Contoso Freight' }))
    await showing('Contoso Freight')
    expect(screen.getByText('1 of 18 discussed · 0 actions')).toBeInTheDocument()
    expect(server.now().meeting?.at_step).toBe(1)

    server.setOnline(true)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() => {
      expect(server.now().meeting?.notes).toHaveLength(1)
    })
    await waitFor(() => {
      expect(server.now().meeting?.at_step).toBe(2)
    })
    const notes = sent(server, NOTES)
    expect(notes.length).toBeGreaterThanOrEqual(2)
    expect(new Set(notes.map((body) => body.client_key)).size).toBe(1)
    expect(server.now().meeting?.items[0]?.discussed).toBe(true)
    await waitFor(() => {
      expect(stored()).not.toContain('Jo calls the CFO')
    })

    // The note is on Northwind's card, read by AI.
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await showing('Northwind Logistics')
    expect(await screen.findByRole('region', { name: 'What did we agree?' })).toHaveTextContent(
      'AI heard:',
    )
  })

  it('asks before leaving with Esc, and stays on Stay', async () => {
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    await showing('Northwind Logistics')

    await user.keyboard('{Escape}')
    const ask = await screen.findByRole('alertdialog', { name: 'Leave the meeting screen?' })
    expect(ask).toHaveTextContent(
      'The meeting stays open. Open it again from Key projects to carry on.',
    )
    // The keys wait while it asks.
    await user.keyboard('{ArrowRight}')
    await user.click(within(ask).getByRole('button', { name: 'Stay' }))
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(
      screen.getByRole('heading', { level: 2, name: 'Northwind Logistics' }),
    ).toBeInTheDocument()
    expect(where()).toBe(MEETING_PATH)

    await user.keyboard('{Escape}')
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Leave' }),
    )
    expect(await screen.findByText('The Key projects page')).toBeInTheDocument()
    // Leaving doesn't end the meeting.
    expect(sent(server, END)).toEqual([])
    expect(server.now().meeting?.state).toBe('open')
  })
})

describe('starting the meeting (choice 7)', () => {
  it('starts one when a link asks, once, and clears the ask so a reload never starts another', async () => {
    const server = serveMeeting(strategyPerson('staff', [RUN]), noMeeting())
    // The start waits until the test lets it answer.
    const fake = globalThis.fetch
    let answer = (): void => undefined
    const held = new Promise<void>((resolve) => {
      answer = resolve
    })
    vi.stubGlobal('fetch', async (request: Request) => {
      const url = new URL(request.url)
      if (request.method === 'POST' && url.pathname === MEETINGS_PATH) await held
      return fake(request)
    })
    open(server, START_MEETING_STATE)
    // It shows the meeting starting, never "No meeting is running." first.
    expect(await screen.findByText('Starting the meeting.')).toBeInTheDocument()
    expect(screen.queryByText('No meeting is running.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Start meeting' })).toBeNull()
    await waitFor(() => {
      expect(where()).toBe(MEETING_PATH)
    })
    answer()
    expect(await showing("Last meeting's actions")).toBeInTheDocument()
    expect(sent(server, START)).toHaveLength(1)
  })

  it('opens the meeting already open when another chair started it first', async () => {
    const server = serve()
    const fake = globalThis.fetch
    let first = true
    vi.stubGlobal('fetch', async (request: Request) => {
      if (first && new URL(request.url).pathname === CURRENT_PATH) {
        first = false
        return Response.json(noMeeting())
      }
      return fake(request)
    })
    open(server, START_MEETING_STATE)
    expect(await showing("Last meeting's actions")).toBeInTheDocument()
    // The server said 409 with the open one's id, and that one opened.
    expect(sent(server, START)).toHaveLength(1)
    expect(server.calls.some((call) => call.method === 'GET' && call.path === ONE)).toBe(true)
  })

  it('says no meeting is running, with Start meeting for the chair', async () => {
    const server = serveMeeting(strategyPerson('staff', [RUN]), noMeeting())
    const { user } = open(server)
    expect(await screen.findByText('No meeting is running.')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Start meeting puts the key projects on this screen, one project at a time.',
      ),
    ).toBeInTheDocument()
    expect(sent(server, START)).toEqual([])
    for (const link of screen.getAllByRole('link', { name: /Key projects/ })) {
      expect(link).toHaveAttribute('href', STRATEGY_MEETING_PATH)
    }
    await user.click(screen.getByRole('button', { name: 'Start meeting' }))
    expect(await showing("Last meeting's actions")).toBeInTheDocument()
    expect(sent(server, START)).toHaveLength(1)
  })

  it('has no Start meeting for someone who can’t run it, even from a link', async () => {
    const server = serveMeeting(strategyPerson('viewer', [RUN]), noMeeting(false))
    open(server, START_MEETING_STATE)
    expect(await screen.findByText('No meeting is running.')).toBeInTheDocument()
    expect(
      screen.getByText(
        'When the chair starts the meeting, the list fills this screen, one project at a time.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start meeting' })).toBeNull()
    await waitFor(() => {
      expect(where()).toBe(MEETING_PATH)
    })
    expect(sent(server, START)).toEqual([])
  })
})

describe('what AI heard', () => {
  beforeEach(() => {
    asWidth(1366)
  })

  it('asks who owns an action when AI isn’t sure, and never guesses', async () => {
    const server = serve(meeting({ at_step: 3 }), [RUN], {
      noteFor: (body) => unsureNote({ body: body.body, project_id: body.project_id ?? null }),
    })
    const { user } = open(server)
    await showing('Harbourside Partners')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    await user.type(
      within(card).getByRole('textbox', { name: 'Type what was agreed' }),
      'Jay sends the layout by Friday{Enter}',
    )
    const note = (await within(card).findByText('AI heard:')).closest(
      '[data-slot="meeting-note"]',
    ) as HTMLElement
    expect(note).toHaveTextContent("Heard “Jay”, but AI isn't sure who that is.")
    const owner = within(note).getByRole('combobox', { name: 'Who owns this?' })
    expect(owner).toHaveTextContent('Pick someone')

    await user.click(within(note).getByRole('button', { name: 'Add' }))
    expect(within(note).getByText('Pick someone on the team.')).toBeInTheDocument()
    expect(owner).toHaveFocus()
    expect(server.calls.some((call) => call.path.endsWith('/add'))).toBe(false)

    await user.click(owner)
    await user.click(await screen.findByRole('option', { name: 'Jo Sample' }))
    await user.click(within(note).getByRole('button', { name: 'Add' }))
    const agreed = await within(card).findByRole('region', {
      name: 'Agreed for Harbourside Partners',
    })
    expect(agreed).toHaveTextContent('Send the layout')
    expect(agreed).toHaveTextContent(/Jo · /)
    const [add] = server.calls.filter((call) => call.path.endsWith('/add'))
    expect(add?.body).toEqual({ picks: [{ key: 'a1', owner_id: JO.id, due_on: '2027-01-15' }] })
  })

  it('Not now leaves what AI heard, and Undo shows it again, with the focus back in the box', async () => {
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    const box = within(card).getByRole('textbox', { name: 'Type what was agreed' })
    await user.type(box, 'Jo sends the layout by Friday{Enter}')
    expect(await within(card).findByText('AI heard:')).toBeInTheDocument()
    const noteId = server.now().meeting?.notes[0]?.id ?? ''

    await user.click(within(card).getByRole('button', { name: 'Not now' }))
    await waitFor(() => {
      expect(within(card).queryByText('AI heard:')).toBeNull()
    })
    expect(sent(server, `POST ${ONE}/notes/${noteId}/not-now`)).toEqual([{ keys: ['a1', 'c1'] }])
    expect(box).toHaveFocus()

    // The toast says what was left, with Undo: the note's proposals come back, as new.
    expect(
      await screen.findByText('Not added: “Jo sends the layout by Friday”'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await within(card).findByText('AI heard:')).toBeInTheDocument()
    expect(sent(server, `POST ${ONE}/notes/${noteId}/undo`)).toEqual([{ keys: ['a1', 'c1'] }])
    expect(within(card).getByRole('button', { name: 'Add both' })).toBeEnabled()
    await waitFor(() => {
      expect(box).toHaveFocus()
    })
    // Nothing was added on the way.
    expect(server.now().meeting?.actions).toEqual([])
    expect(server.now().meeting?.changes).toEqual([])
  })

  it('keeps a typed note as it is with AI off, and the chair adds the action by hand', async () => {
    const server = serve(meeting({ at_step: 1, ai_on: false }), [RUN], {
      noteFor: (body) => keptNote({ body: body.body, project_id: body.project_id ?? null }),
    })
    const { user } = open(server)
    await showing('Northwind Logistics')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    expect(card).toHaveTextContent('AI is off, so a note is kept as it is. Add the action by hand.')
    await user.type(
      within(card).getByRole('textbox', { name: 'Type what was agreed' }),
      'Jo sends the layout by Friday{Enter}',
    )
    const byHand = await within(card).findByRole('form', { name: 'Add an action by hand' })
    expect(card).toHaveTextContent(
      'AI is off, so this note is kept as it is. Add any action by hand.',
    )
    expect(within(byHand).getByRole('textbox', { name: 'What' })).toHaveValue(
      'Jo sends the layout by Friday',
    )
    // A week after the meeting, until the chair picks another day.
    expect(within(byHand).getByLabelText('By when')).toHaveValue('2026-12-29')
    await user.click(within(byHand).getByRole('combobox', { name: 'Who does it' }))
    await user.click(await screen.findByRole('option', { name: 'Jo Sample' }))
    await user.click(within(byHand).getByRole('button', { name: 'Add action' }))

    const agreed = await within(card).findByRole('region', {
      name: 'Agreed for Northwind Logistics',
    })
    expect(agreed).toHaveTextContent('Jo sends the layout by Friday')
    expect(sent(server, `POST ${ONE}/actions`)).toEqual([
      {
        project_id: NORTHWIND.project_id,
        what: 'Jo sends the layout by Friday',
        owner_id: JO.id,
        due_on: '2026-12-29',
      },
    ])
    // The note is handled: it doesn't ask again.
    expect(within(card).queryByRole('form', { name: 'Add an action by hand' })).toBeNull()
  })
})

/** The server's refusal, as a fake answer. */
function refused(): Response {
  return Response.json(
    { title: 'Who owns this?', status: 422, code: 'meeting_person_invalid', detail: null },
    { status: 422 },
  )
}

/**
 * Holds the first call that `matches` until the test lets it go: with the server's own answer,
 * or another one.
 */
function holdFirst(matches: (method: string, path: string) => boolean) {
  let release: (answer?: Response) => void = () => undefined
  let held = false
  const before: ServeOptions['before'] = (call, answer) => {
    if (held || !matches(call.method, call.path)) return undefined
    held = true
    return new Promise<Response>((resolve) => {
      release = (given) => {
        resolve(given ?? answer())
      }
    })
  }
  return { before, release: (given?: Response) => release(given) }
}

describe('a press on its way (DESIGN.md "A busy button keeps the focus")', () => {
  beforeEach(() => {
    asWidth(1366)
  })

  it('keeps the focus on Add both, sends a second Enter nowhere, and keeps it when it fails', async () => {
    const hold = holdFirst((method, path) => method === 'POST' && path.endsWith('/add'))
    const server = serve(meeting({ at_step: 1 }), [RUN], { before: hold.before })
    const { user } = open(server)
    await showing('Northwind Logistics')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    await user.type(
      within(card).getByRole('textbox', { name: 'Type what was agreed' }),
      'Jo sends the layout by Friday{Enter}',
    )
    const add = await within(card).findByRole('button', { name: 'Add both' })
    add.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(add).toHaveAttribute('aria-disabled', 'true')
    })
    expect(add).not.toBeDisabled()
    expect(add).toHaveFocus()
    // The picks stay as they are while it goes.
    expect(within(card).getByRole('combobox', { name: 'Who does it' })).not.toBeDisabled()
    expect(within(card).getByRole('button', { name: 'Not now' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await user.keyboard('{Enter}')
    expect(server.calls.filter((call) => call.path.endsWith('/add'))).toHaveLength(1)

    // It fails: the line says why, and the focus is still on Add both, ready to try again.
    hold.release(refused())
    expect(await within(card).findByRole('alert')).toHaveTextContent('Who owns this?')
    await waitFor(() => {
      expect(add).not.toHaveAttribute('aria-disabled')
    })
    expect(add).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(
      await within(card).findByRole('region', { name: 'Agreed for Northwind Logistics' }),
    ).toHaveTextContent('Send two reception options')
    expect(server.calls.filter((call) => call.path.endsWith('/add'))).toHaveLength(2)
    await waitFor(() => {
      expect(within(card).getByRole('textbox', { name: 'Type what was agreed' })).toHaveFocus()
    })
  })

  it('keeps the focus in the box Enter was pressed in while an action by hand goes, and sends it once', async () => {
    const hold = holdFirst((method, path) => method === 'POST' && path.endsWith('/actions'))
    const server = serve(meeting({ at_step: 1, ai_on: false }), [RUN], {
      noteFor: (body) => keptNote({ body: body.body, project_id: body.project_id ?? null }),
      before: hold.before,
    })
    const { user } = open(server)
    await showing('Northwind Logistics')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    await user.type(
      within(card).getByRole('textbox', { name: 'Type what was agreed' }),
      'Jo sends the layout by Friday{Enter}',
    )
    const byHand = await within(card).findByRole('form', { name: 'Add an action by hand' })
    await user.click(within(byHand).getByRole('combobox', { name: 'Who does it' }))
    await user.click(await screen.findByRole('option', { name: 'Jo Sample' }))
    const what = within(byHand).getByRole('textbox', { name: 'What' })
    await user.click(what)
    await user.keyboard('{Enter}')
    const button = within(byHand).getByRole('button', { name: 'Add action' })
    await waitFor(() => {
      expect(button).toHaveAttribute('aria-disabled', 'true')
    })
    expect(button).not.toBeDisabled()
    expect(what).not.toBeDisabled()
    expect(what).toHaveFocus()
    await user.keyboard('{Enter}')
    await user.click(button)
    expect(sent(server, `POST ${ONE}/actions`)).toHaveLength(1)

    hold.release()
    expect(
      await within(card).findByRole('region', { name: 'Agreed for Northwind Logistics' }),
    ).toHaveTextContent('Jo sends the layout by Friday')
    expect(sent(server, `POST ${ONE}/actions`)).toHaveLength(1)
  })

  it('keeps the focus on Take back while it goes, then moves it to the next row, then to the box', async () => {
    const hold = holdFirst((method, path) => method === 'DELETE' && path.includes('/actions/'))
    const server = serve({ ...meetingUnderWay(), at_step: 3 }, [RUN], { before: hold.before })
    const { user } = open(server)
    await showing('Harbourside Partners')
    const agreed = screen.getByRole('region', { name: 'Agreed for Harbourside Partners' })
    const first = within(agreed).getByRole('button', {
      name: 'Take back: Send two reception options',
    })
    const second = within(agreed).getByRole('button', { name: 'Take back: Value' })
    first.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(first).toHaveAttribute('aria-disabled', 'true')
    })
    expect(second).toHaveAttribute('aria-disabled', 'true')
    expect(first).not.toBeDisabled()
    expect(first).toHaveFocus()
    await user.keyboard('{Enter}')
    await user.click(second)
    expect(server.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1)

    // It goes, and the row leaves: the focus moves to the next row's Take back.
    hold.release()
    await waitFor(() => {
      expect(first).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(second).toHaveFocus()
    })
    // The last one leaves with its list: the focus goes back to the box to type in.
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Agreed for Harbourside Partners' })).toBeNull()
    })
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Type what was agreed' })).toHaveFocus()
    })
    expect(server.calls.filter((call) => call.method === 'DELETE')).toHaveLength(2)
  })
})

describe('the keyboard', () => {
  beforeEach(() => {
    asWidth(1366)
  })

  it('goes on from the empty box to type in with →, and the focus follows to the next box', async () => {
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    await user.type(
      screen.getByRole('textbox', { name: 'Type what was agreed' }),
      'Jo calls the CFO on Monday{Enter}',
    )
    // The note is in, the box is empty: → moves on, and the next project's box has the focus.
    await user.keyboard('{ArrowRight}')
    await showing('Contoso Freight')
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Type what was agreed' })).toHaveFocus()
    })
    expect(sent(server, NOTES)).toHaveLength(1)
  })

  it('gives the focus to the next project’s name when it was on a button in the one that left', async () => {
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    within(card).getByRole('button', { name: 'Add' }).focus()
    await user.keyboard('{ArrowRight}')
    const next = await showing('Contoso Freight')
    await waitFor(() => {
      expect(next).toHaveFocus()
    })
  })

  it('stops Talk with Esc and puts what it heard in the box, instead of leaving', async () => {
    const mic = new FakeMic()
    mic.install()
    const server = serve(meeting({ at_step: 1, voice_tool: 'browser_service' }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    await screen.findByRole('button', { name: 'Talk' })
    await user.keyboard('v')
    await screen.findByRole('button', { name: 'Listening… tap to stop' })
    await waitFor(() => {
      expect(mic.recognitions.length).toBeGreaterThan(0)
    })
    act(() => {
      mic.recognitions.at(-1)?.result('Sam sends the programme')
    })
    await screen.findByText('Sam sends the programme')
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Type what was agreed' })).toHaveValue(
        'Sam sends the programme',
      )
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(sent(server, NOTES)).toEqual([])
    await waitFor(() => {
      expect(mic.live()).toBe(0)
    })
  })
})

describe('a project, as the room reads it', () => {
  beforeEach(() => {
    asWidth(1366)
  })

  /** The project's card on screen, by its name: the one that leaves stays a moment, hidden. */
  async function cardOf(name: string): Promise<HTMLElement> {
    const card = (await showing(name)).closest<HTMLElement>('[data-slot="meeting-project"]')
    if (!card) throw new Error(`No card for ${name}`)
    return card
  }

  it('says where it is, and what changed since the last meeting, as Key projects does', async () => {
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    const northwind = await cardOf('Northwind Logistics')
    expect(northwind.querySelector('[data-slot="meeting-project-where"]')).toHaveTextContent(
      'New head office, 2 floors · Melbourne',
    )
    const since = northwind.querySelector<HTMLElement>('[data-slot="meeting-since"]')
    if (!since) throw new Error('No "Since the last meeting"')
    expect(within(since).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Since the last meeting',
    )
    expect(
      within(since)
        .getAllByRole('listitem')
        .map((line) => line.textContent),
    ).toEqual(['Value went from A$2M to A$2.4M', 'Strategy date moved from 3 Dec to 10 Dec'])
    expect(northwind.querySelector('[data-slot="meeting-news"]')).toBeNull()

    // Nothing changed, and in the news: the mark Key projects' row has.
    await user.click(screen.getByRole('button', { name: 'Next: Contoso Freight' }))
    await showing('Contoso Freight')
    await user.click(screen.getByRole('button', { name: 'Next: Harbourside Partners' }))
    const harbourside = await cardOf('Harbourside Partners')
    expect(harbourside).toHaveTextContent('Level 12 fit-out · Sydney')
    expect(harbourside.querySelector('[data-slot="meeting-since"]')).toHaveTextContent(
      'Since the last meetingNo changes since 15 Dec',
    )
    expect(harbourside.querySelector('[data-slot="meeting-news"]')).toHaveTextContent('In the news')

    // New on the list, with no place known: the deal's name alone.
    await user.click(screen.getByRole('button', { name: 'Next: Example Health' }))
    const health = await cardOf('Example Health')
    expect(health.querySelector('[data-slot="meeting-project-where"]')).toHaveTextContent(
      /^Clinic and admin floors$/,
    )
    expect(health.querySelector('[data-slot="meeting-since"]')).toHaveTextContent(
      'New on the list since 15 Dec',
    )
  })

  it('has no "Since the last meeting" at the first meeting', async () => {
    const server = serve(
      meeting({
        at_step: 1,
        last: {
          meeting_on: null,
          words: 'No actions from the last meeting.',
          done: 0,
          total: 0,
          actions: [],
        },
      }),
    )
    open(server)
    const northwind = await cardOf('Northwind Logistics')
    expect(northwind.querySelector('[data-slot="meeting-since"]')).toBeNull()
    expect(northwind).toHaveTextContent('New head office, 2 floors · Melbourne')
  })
})

describe('Talk’s voice tool, from the meeting’s own read', () => {
  it('is typing only when the Admin picked typing: no Talk, and V types a v', async () => {
    asWidth(1366)
    const server = serve(meeting({ at_step: 1, voice_tool: 'typing' }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    const card = screen.getByRole('region', { name: 'What did we agree?' })
    const box = within(card).getByRole('textbox', { name: 'Type what was agreed' })
    expect(screen.queryByRole('button', { name: 'Talk' })).toBeNull()
    await user.click(box)
    await user.keyboard('v')
    expect(box).toHaveValue('v')
    expect(screen.queryByRole('button', { name: 'Listening… tap to stop' })).toBeNull()
    expect(server.calls.filter((call) => call.path.includes('/companies/'))).toEqual([])
  })
})

describe('someone who can open the meeting but not run it', () => {
  it('moves through it on their own screen, and nothing is sent or added', async () => {
    asWidth(1366)
    const server = serveMeeting(strategyPerson('viewer', [RUN]), {
      meeting: meeting({ can_run: false }),
      can_run: false,
    })
    const { user } = open(server)
    await showing("Last meeting's actions")
    expect(screen.queryByRole('button', { name: 'End meeting' })).toBeNull()
    await user.keyboard('{ArrowRight}')
    await showing('Northwind Logistics')
    expect(screen.queryByRole('region', { name: 'What did we agree?' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Nothing to discuss' })).toBeNull()
    expect(sent(server, STEP)).toEqual([])
  })
})

/** True when a media query matches a window this wide, with a finger under 1024px. */
function matchesAt(media: string, width: number): boolean {
  return media.split(',').some((part) => {
    const min = /min-width:\s*([\d.]+)px/.exec(part)
    const max = /max-width:\s*([\d.]+)px/.exec(part)
    if (min) return width >= Number(min[1])
    if (max) return width <= Number(max[1])
    return part.includes('pointer: coarse') && width < 1024
  })
}

/**
 * A window whose width changes the way a browser's does: each media query's list that changed
 * hears "change" in turn, oldest first, and React draws between two of them (a browser runs the
 * work React queued there). Gives the function that changes the width.
 */
function resizableWindow(start: number): (width: number) => Promise<void> {
  let width = start
  const lists: { media: string; was: boolean; heard: Set<EventListenerOrEventListenerObject> }[] =
    []
  vi.spyOn(window, 'matchMedia').mockImplementation((media: string): MediaQueryList => {
    const list = {
      media,
      was: matchesAt(media, width),
      heard: new Set<EventListenerOrEventListenerObject>(),
    }
    lists.push(list)
    return {
      get matches() {
        return matchesAt(media, width)
      },
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        list.heard.add(listener)
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        list.heard.delete(listener)
      },
      dispatchEvent: () => false,
    }
  })
  return async (to: number) => {
    width = to
    for (const list of lists) {
      const now = matchesAt(list.media, width)
      if (now === list.was) continue
      list.was = now
      for (const listener of [...list.heard]) {
        await act(async () => {
          const change = new Event('change')
          if (typeof listener === 'function') listener(change)
          else listener.handleEvent(change)
          await Promise.resolve()
        })
      }
    }
  }
}

describe('the window’s width changing', () => {
  it('moves the agenda to the top bar’s panel under 1280px and back, with nothing broken', async () => {
    const resize = resizableWindow(1366)
    const server = serve(meeting({ at_step: 1 }))
    const { user } = open(server)
    await showing('Northwind Logistics')
    expect(screen.getByRole('navigation', { name: 'Agenda' })).toBeInTheDocument()

    // A laptop's window snapped to half a meeting room's screen, or a tablet turned upright.
    await resize(1024)
    await showing('Northwind Logistics')
    expect(screen.queryByRole('navigation', { name: 'Agenda' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Agenda' }))
    const panel = await screen.findByRole('dialog', { name: 'Agenda' })
    await user.click(within(panel).getByRole('button', { name: /Harbourside Partners/ }))
    await showing('Harbourside Partners')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Agenda' })).toBeNull()
    })

    await resize(1366)
    const agenda = screen.getByRole('navigation', { name: 'Agenda' })
    expect(within(agenda).getByRole('button', { name: /Harbourside Partners/ })).toHaveAttribute(
      'aria-current',
      'step',
    )
    expect(screen.queryByRole('button', { name: 'Agenda' })).toBeNull()
  })
})

describe('ending the meeting', () => {
  beforeEach(() => {
    asWidth(1366)
  })

  it('End meeting asks first, then AI writes the minutes and the Minutes page opens', async () => {
    const server = serve(meeting({ at_step: 2 }))
    const { user } = open(server)
    await showing('Contoso Freight')
    await user.click(screen.getByRole('button', { name: 'End meeting' }))
    const ask = await screen.findByRole('alertdialog', { name: 'End the meeting?' })
    expect(ask).toHaveTextContent(
      'The minutes are written next. Nothing goes to HubSpot until you check them and send.',
    )
    await user.click(within(ask).getByRole('button', { name: 'End meeting' }))
    expect(await screen.findByText('The Minutes page')).toBeInTheDocument()
    expect(sent(server, END)).toHaveLength(1)
    // From the top bar, the project on screen isn't marked.
    expect(sent(server, STEP)).toEqual([])
  })

  it('on the last project, the button ends the meeting and marks it discussed first', async () => {
    const server = serve(meeting({ at_step: 18 }))
    const { user } = open(server)
    await showing('Fourth Coffee')
    expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull()
    expect(screen.getByText('19 of 19')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'End meeting and check the minutes' }))
    expect(await screen.findByText('The Minutes page')).toBeInTheDocument()
    const order = server.calls
      .map((call) => `${call.method} ${call.path}`)
      .filter((call) => call === STEP || call === END)
    expect(order).toEqual([STEP, END])
    expect(sent(server, STEP)).toEqual([
      { at_step: 18, project_id: itemAt(18).project_id, mark: 'discussed' },
    ])
  })

  it('waits while a note is still to send, and says why', async () => {
    const server = serve(meeting({ at_step: 18 }))
    const { user } = open(server)
    await showing('Fourth Coffee')
    server.setOnline(false)
    await user.type(
      screen.getByRole('textbox', { name: 'Type what was agreed' }),
      'Chris books the walk-through{Enter}',
    )
    await screen.findByText("Saved here. It will send when you're back online.")
    expect(screen.getByRole('button', { name: 'End meeting and check the minutes' })).toBeDisabled()
    expect(
      screen.getByText('1 note still to send. End the meeting once it is sent.'),
    ).toBeInTheDocument()

    server.setOnline(true)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'End meeting and check the minutes' }),
      ).toBeEnabled()
    })
    expect(sent(server, END)).toEqual([])
  })
})
