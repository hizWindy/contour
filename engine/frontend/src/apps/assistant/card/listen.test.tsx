/**
 * The card listens while it is open (PLAN-V33 choice 13, T2-5): after a spoken command, from the
 * moment it opens until it closes, and each thing said is read on its own. One describe for each
 * line of the step's "Done when", with the fake speech service, a fake clock and a fake server;
 * nothing real is sent. These open the card with no conversation, as with "Keep listening" off;
 * `conversation.test.tsx` and `voice/pill.test.tsx` have it with "Keep listening" on. Made-up
 * names only: Sample Logistics Pty Ltd.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { AssistantCommand, AssistantCommandIn, AssistantCompanyFind } from '@/api/types'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import type { VoiceToolMaker } from '@/apps/companies/call-notes/mic/voice-tool'
import { mockApi, type Answer } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { TIMES } from '../voice/bar-session'
import { CANCEL_WORDS, SEND_WORDS, sendOrCancel } from './draft'
import { API, CLOCK, command, NORTHWIND, options, SAM, taskCommand, write } from './fixtures'
import { CardHost } from './host'
import { readChunk, sentencesOf } from './listen'
import { CARD_TIMES, type CardTimes } from './times'
import { closeCard, openCard } from './store'

const LISTENING = "Listening. Say 'send it', or press Enter."
/** In touch mode, where the card hides its key hints (from T2-6's check; TBC). */
const LISTENING_TOUCH = "Listening. Say 'send it', or tap Add task."
const TASK_WORDS = 'Add a task to send Sample Logistics the quote on Friday'
const TASK_CARD = 'Add a task for you: send Sample Logistics the quote, due Fri 27 Nov.'
const SENDING = 'Adding the task in HubSpot'
const KEPT = 'Not sent. Your draft is kept in this browser.'
const HOLD = 5000
const FIND = '/api/v1/companies/assistant/companies/find'
const NEW_IN_HUBSPOT = "Northwind Pty Ltd is new in HubSpot. We'll use it."

/** A task for a company the command found nowhere: the card's search box asks for it. */
function northWindTask(): AssistantCommand {
  return taskCommand({
    company: { found: null, choices: [], from_page: false, heard: 'North Wind' },
  })
}

/** The card's find: "North Wind" is Northwind, one company, new in HubSpot. */
const FOUND_NORTHWIND: Answer = () => {
  const answer: AssistantCompanyFind = {
    company: {
      heard: 'North Wind',
      from_page: false,
      found: NORTHWIND,
      choices: [],
      from_hubspot: true,
      can_add: false,
    },
    line: NEW_IN_HUBSPOT,
  }
  return Response.json(answer)
}

/** The command step answers by the words said (V's change on the card). */
function byWords(answers: Record<string, AssistantCommand>): Answer {
  return (call) => {
    const said = (call.body as AssistantCommandIn).text
    return Response.json(answers[said] ?? command({ action: 'unknown', read_back: 'No.' }))
  }
}

/**
 * A card from a spoken command, with no conversation. Enter works at once unless `times` says.
 * `made` is another command than the task's, and `server` more answers of the fake server.
 */
function show({
  times = {},
  answers = {},
  source = 'mic',
  made = taskCommand(),
  server = {},
}: {
  times?: Partial<CardTimes>
  answers?: Record<string, AssistantCommand>
  source?: 'mic' | 'typed'
  made?: AssistantCommand
  server?: Record<string, unknown>
} = {}) {
  const mic = new FakeMic()
  // How many other voice tools were still open as each one was made: never any (one mic at a time).
  const othersOpen: number[] = []
  const makeTool: VoiceToolMaker = (events) => {
    othersOpen.push(mic.tools.filter((one) => !one.stopped && !one.aborted).length)
    return mic.tool(events)
  }
  const calls = mockApi({
    [API.options]: options(),
    [API.summary]: { to_confirm: 0, needs_look: 0, logged_today: 0 },
    [API.command]: byWords(answers),
    [API.taskPreview]: write(),
    [API.tasks]: write({ status: 'done' }),
    [API.team]: [SAM],
    ...server,
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
  const view = renderWithProviders(
    <CardHost env={mic.env()} makeTool={makeTool} times={{ guard: 0, preview: 0, ...times }} />,
    { queryClient },
  )
  act(() => {
    openCard({ kind: 'command', command: made, words: TASK_WORDS, source })
  })
  const posts = (path: string) =>
    calls.filter((call) => call.path === path && call.method === 'POST')
  return { mic, posts, othersOpen, ...view }
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The card's strip: there while its own mic listens. */
function strip(card: HTMLElement): HTMLElement | null {
  return card.querySelector<HTMLElement>('[data-slot=card-listen]')
}

/**
 * The strip's line, kept empty while the rep holds the listening back for a while, so the card
 * doesn't move (TBC at the look). Gone once the listening is over for good.
 */
function heldLine(card: HTMLElement): HTMLElement | null {
  return card.querySelector<HTMLElement>('[data-slot=card-listen-held]')
}

/** The card is open, and its own mic listens: the strip shows, and the newest tool started. */
async function listening(mic: FakeMic) {
  const card = await screen.findByRole('dialog', { name: TASK_CARD })
  await waitFor(() => {
    expect(strip(card)).not.toBeNull()
  })
  await waitFor(() => {
    expect(mic.tools.at(-1)?.started).toBe(true)
  })
  await waitFor(() => {
    expect(within(card).getByRole('button', { name: 'Add task' })).toHaveFocus()
  })
  return card
}

/** The rep says one thing: the voice tool writes it out as one chunk. */
async function say(mic: FakeMic, words: string) {
  act(() => {
    mic.say(words)
  })
  await wait(50)
}

/** The card's own mic is let go: no track is open. */
async function micOff(mic: FakeMic) {
  await waitFor(() => {
    expect(mic.live()).toBe(0)
  })
}

/**
 * The card is still open, and its own mic is off: its strip is gone (an empty line may keep its
 * place), and its mic let go.
 */
async function notListening(mic: FakeMic, card: HTMLElement) {
  await waitFor(() => {
    expect(strip(card)).toBeNull()
  })
  await micOff(mic)
  // Its read-back changes once a box is typed in: the dialog is the same one.
  expect(screen.getByRole('dialog')).toBe(card)
}

/** Nothing is sending: no hold toast, and the card is still open. */
function notSending(card: HTMLElement) {
  expect(screen.queryByText(SENDING)).toBeNull()
  expect(card).toBeInTheDocument()
}

afterEach(() => {
  act(() => {
    closeCard()
    toast.dismiss()
  })
  window.localStorage.clear()
})

describe('each thing said is read on its own (choice 13)', () => {
  it('splits a chunk into its sentences', () => {
    expect(sentencesOf('Looks right. Send it.')).toEqual(['Looks right', 'Send it'])
    expect(sentencesOf('send it')).toEqual(['send it'])
    expect(sentencesOf('  ')).toEqual([])
  })

  it.each([
    ['Send it.', 'send'],
    ['Looks right. Send it.', 'send'],
    ['Okay! Cancel that.', 'cancel'],
    // In one chunk, its last sentence counts: the last thing said.
    ['Send it. Cancel.', 'cancel'],
    ['Cancel. Send it.', 'send'],
    ['Send it. Actually, no.', null],
    ['Send it. Thanks.', null],
    // It must be one of the words whole.
    ['Looks right, send it', null],
    ["Don't send it.", null],
    ['Send it to Jo on Friday.', null],
    ['Looks right.', null],
    ['', null],
  ])('%j reads as %s', (chunk, said) => {
    expect(readChunk(chunk)).toBe(said)
  })

  it('the card’s lists are the server’s, word for word (`assistant_form.py`)', () => {
    const server = readFileSync(
      join(
        import.meta.dirname,
        '..',
        '..',
        '..',
        '..',
        '..',
        'backend',
        'apps',
        'companies',
        'assistant_form.py',
      ),
      'utf8',
    )
    const wordsOf = (name: string): string[] => {
      const found = new RegExp(`^${name}: Final = frozenset\\(\\s*\\{([^}]*)\\}`, 'm').exec(server)
      expect(found, name).not.toBeNull()
      return [...(found?.[1] ?? '').matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? '').sort()
    }
    expect([...SEND_WORDS].sort()).toEqual(wordsOf('SEND_WORDS'))
    expect([...CANCEL_WORDS].sort()).toEqual(wordsOf('CANCEL_WORDS'))
    for (const words of SEND_WORDS) expect(sendOrCancel(words)).toBe('send')
    for (const words of CANCEL_WORDS) expect(sendOrCancel(words)).toBe('cancel')
  })
})

describe('"send it" and "cancel" after other words', () => {
  it('"send it" sends after other words, and the send still waits in the 5 second hold, with Undo', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts, user } = show()
    const card = await listening(mic)
    await say(mic, 'Looks right')
    await say(mic, 'Sample Logistics wants it by Friday')
    notSending(card)
    expect(strip(card)).toHaveTextContent(LISTENING)
    await say(mic, 'send it')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
    // The mic is let go as the hold starts.
    await micOff(mic)
    expect(mic.tools[0]?.aborted).toBe(true)
    await wait(3000)
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await wait(HOLD)
    expect(posts(API.tasks)).toHaveLength(0)
    // The card opens again with the draft: it was undone, not sent.
    expect(await screen.findByRole('dialog', { name: TASK_CARD })).toBeInTheDocument()
  })

  it('"Looks right. Send it." in one breath sends too, once the 5 seconds are over', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts } = show()
    await listening(mic)
    await say(mic, 'Looks right. Send it.')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
    expect(posts(API.tasks)).toHaveLength(0)
    await wait(HOLD)
    await waitFor(() => {
      expect(posts(API.tasks)).toHaveLength(1)
    })
  })

  it('words that only hold "send it" never send, and it listens on', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts } = show()
    const card = await listening(mic)
    await say(mic, "Don't send it")
    await say(mic, 'send it to Jo on Friday')
    await say(mic, 'Looks right, send it')
    // Words still being heard are never read: they can still change.
    act(() => {
      mic.hear('send it')
    })
    await wait(HOLD)
    notSending(card)
    expect(posts(API.tasks)).toHaveLength(0)
    expect(strip(card)).toHaveTextContent(LISTENING)
    expect(mic.live()).toBe(1)
  })

  it('"cancel" after other words cancels the same way, and the draft is kept', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, posts } = show()
    const card = await listening(mic)
    await say(mic, 'Hmm, not yet')
    notSending(card)
    await say(mic, 'cancel')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(screen.getByText(KEPT)).toBeInTheDocument()
    expect(mic.live()).toBe(0)
    expect(posts(API.tasks)).toHaveLength(0)
  })

  it('"send it" while a box is still to fill goes there, as Enter does, and it listens on', async () => {
    vi.useFakeTimers(CLOCK)
    const mic = new FakeMic()
    mockApi({
      [API.options]: options(),
      [API.summary]: { to_confirm: 0, needs_look: 0, logged_today: 0 },
      [API.taskPreview]: write(),
      [API.tasks]: write({ status: 'done' }),
      [API.team]: [SAM],
    })
    const queryClient = createTestQueryClient()
    queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
    renderWithProviders(
      <CardHost env={mic.env()} makeTool={mic.tool} times={{ guard: 0, preview: 0 }} />,
      { queryClient },
    )
    const empty = taskCommand()
    act(() => {
      openCard({
        kind: 'command',
        command: { ...empty, task: empty.task ? { ...empty.task, subject: '' } : null },
        words: TASK_WORDS,
        source: 'mic',
      })
    })
    const card = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(strip(card)).not.toBeNull()
    })
    await waitFor(() => {
      expect(mic.tools.at(-1)?.started).toBe(true)
    })
    await say(mic, 'send it')
    await waitFor(() => {
      expect(within(card).getByRole('textbox', { name: 'What to do' })).toHaveFocus()
    })
    notSending(card)
    // The box has the focus, and nothing typed yet: it still listens.
    expect(strip(card)).toHaveTextContent(LISTENING)
    expect(mic.tools).toHaveLength(1)
  })
})

describe('typing in a box holds it back; other clicks and keys don’t end it', () => {
  it('other keys and clicks don’t end it: Tab, a click on the card, a click into a box', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user, posts } = show()
    const card = await listening(mic)
    await user.keyboard('{Tab}')
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    await user.click(within(card).getByText(TASK_CARD))
    await user.click(within(card).getByRole('textbox', { name: 'What to do' }))
    expect(strip(card)).toHaveTextContent(LISTENING)
    // The same mic all along.
    expect(mic.tools).toHaveLength(1)
    expect(mic.live()).toBe(1)
    await say(mic, 'send it')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
    await wait(HOLD)
    await waitFor(() => {
      expect(posts(API.tasks)).toHaveLength(1)
    })
  })

  it('typing in a box lets the mic go, and nothing sends; leaving the box listens again', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user, posts, othersOpen } = show()
    const card = await listening(mic)
    const more = within(card).getByRole('textbox', { name: 'More words' })
    await user.click(more)
    await user.keyboard('Call first. ')
    await notListening(mic, card)
    // The strip keeps its line, empty, so the card doesn't move under the caret. Nobody hears it.
    expect(heldLine(card)).toHaveClass('invisible')
    expect(card).not.toHaveAccessibleDescription(LISTENING)
    // Said while typing: the mic is off, so nothing hears it.
    await say(mic, 'send it')
    await wait(HOLD)
    notSending(card)
    expect(posts(API.tasks)).toHaveLength(0)
    // Leaving the box: it listens again, with a new mic.
    await user.keyboard('{Tab}')
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING)
    })
    expect(heldLine(card)).toBeNull()
    await waitFor(() => {
      expect(mic.tools).toHaveLength(2)
    })
    await waitFor(() => {
      expect(mic.tools[1]?.started).toBe(true)
    })
    expect(mic.live()).toBe(1)
    await say(mic, 'send it')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
    await wait(HOLD)
    await waitFor(() => {
      expect(posts(API.tasks)).toHaveLength(1)
    })
    expect(posts(API.tasks)[0]?.body).toMatchObject({ body: 'Call first.' })
    expect(othersOpen).toEqual([0, 0])
  })

  it('Esc that leaves a box listens again too', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    await user.click(within(card).getByRole('textbox', { name: 'More words' }))
    await user.keyboard('x')
    await notListening(mic, card)
    await user.keyboard('{Escape}')
    expect(within(card).getByRole('button', { name: 'Add task' })).toHaveFocus()
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING)
    })
    await waitFor(() => {
      expect(mic.live()).toBe(1)
    })
  })

  it('a company picked from the search box, which goes with the focus in it, leaves the box: "send it" sends', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user, posts } = show({
      made: northWindTask(),
      server: { [FIND]: FOUND_NORTHWIND, [API.search]: { people: [], companies: [] } },
    })
    const card = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(strip(card)).not.toBeNull()
    })
    await waitFor(() => {
      expect(mic.tools.at(-1)?.started).toBe(true)
    })
    const box = within(card).getByRole('textbox', { name: 'Find a company' })
    await user.clear(box)
    await user.type(box, 'North Wind')
    await notListening(mic, card)
    // Enter with one company found: it is the task's company, and its search box goes.
    await user.keyboard('{Enter}')
    expect(await within(card).findByText(NEW_IN_HUBSPOT)).toBeInTheDocument()
    expect(within(card).queryByRole('textbox', { name: 'Find a company' })).toBeNull()
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING)
    })
    await waitFor(() => {
      expect(mic.live()).toBe(1)
    })
    await say(mic, 'send it')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
    await wait(HOLD)
    await waitFor(() => {
      expect(posts(API.tasks)).toHaveLength(1)
    })
    expect(posts(API.tasks)[0]?.body).toMatchObject({ company_key: NORTHWIND.key })
  })

  it('the box typed in going, with no focus moved anywhere, leaves it too', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show({
      made: northWindTask(),
      server: { [FIND]: FOUND_NORTHWIND, [API.search]: { people: [], companies: [] } },
    })
    const card = await screen.findByRole('dialog')
    await waitFor(() => {
      expect(mic.tools.at(-1)?.started).toBe(true)
    })
    const box = within(card).getByRole('textbox', { name: 'Find a company' })
    await user.clear(box)
    await user.type(box, 'North Wind')
    await notListening(mic, card)
    // Nothing takes the focus once the box goes: only the box being gone can say it was left.
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => undefined)
    await user.keyboard('{Enter}')
    expect(await within(card).findByText(NEW_IN_HUBSPOT)).toBeInTheDocument()
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING)
    })
    await waitFor(() => {
      expect(mic.live()).toBe(1)
    })
  })

  it('another window in front while the rep types doesn’t leave the box: no mic opens until the focus moves on', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    const more = within(card).getByRole('textbox', { name: 'More words' })
    await user.click(more)
    await user.keyboard('Call first.')
    await notListening(mic, card)
    // Another app comes to the front: the box keeps the page's focus, and only sees a blur.
    act(() => {
      fireEvent.blur(more)
      fireEvent.focusOut(more)
      fireEvent.blur(window)
    })
    await wait(1000)
    expect(strip(card)).toBeNull()
    expect(mic.live()).toBe(0)
    expect(mic.tools).toHaveLength(1)
    // Back to the window: the box takes the focus again, and still holds it back.
    act(() => {
      fireEvent.focus(window)
      fireEvent.focus(more)
      fireEvent.focusIn(more)
    })
    await wait(1000)
    expect(mic.live()).toBe(0)
    expect(mic.tools).toHaveLength(1)
    // The focus moves on in the page: it listens again.
    await user.keyboard('{Tab}')
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING)
    })
    await waitFor(() => {
      expect(mic.live()).toBe(1)
    })
  })
})

describe('what stops it', () => {
  it('Send (a click) lets the mic go', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    await user.click(within(card).getByRole('button', { name: 'Add task' }))
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
    await micOff(mic)
    expect(mic.tools).toHaveLength(1)
  })

  it('Cancel lets the mic go', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    await user.click(within(card).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText(KEPT)).toBeInTheDocument()
    await micOff(mic)
    expect(mic.tools).toHaveLength(1)
  })

  it('Esc closes the card and lets the mic go', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    await listening(mic)
    await user.keyboard('{Escape}')
    expect(await screen.findByText(KEPT)).toBeInTheDocument()
    await micOff(mic)
    expect(mic.tools).toHaveLength(1)
  })

  it('the card closing some other way lets the mic go', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic } = show()
    await listening(mic)
    act(() => {
      closeCard()
    })
    await micOff(mic)
    await wait(1000)
    expect(mic.tools).toHaveLength(1)
  })

  it('a hidden tab stops it for good; the card stays, and Enter still sends', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    const page = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await notListening(mic, card)
    page.mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await wait(100)
    expect(strip(card)).toBeNull()
    // Over for good: no line is kept for it.
    expect(heldLine(card)).toBeNull()
    expect(mic.tools).toHaveLength(1)
    await user.keyboard('{Enter}')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
  })

  it('a hidden tab while the rep types stops it for good too: leaving the box opens no mic', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    await user.click(within(card).getByRole('textbox', { name: 'More words' }))
    await user.keyboard('x')
    await notListening(mic, card)
    const page = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    page.mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await user.keyboard('{Tab}')
    await wait(1000)
    expect(strip(card)).toBeNull()
    expect(heldLine(card)).toBeNull()
    expect(mic.tools).toHaveLength(1)
    expect(mic.live()).toBe(0)
  })

  it('2 minutes with no words stop it (`quiet`, TBC); words start the 2 minutes again', async () => {
    expect(CARD_TIMES.quiet).toBe(120_000)
    expect(CARD_TIMES.quiet).toBe(TIMES.quiet)
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    await wait(110_000)
    expect(strip(card)).toHaveTextContent(LISTENING)
    // Words still being heard are words too.
    act(() => {
      mic.hear('Sample')
    })
    await wait(110_000)
    expect(strip(card)).toHaveTextContent(LISTENING)
    await say(mic, 'Sample Logistics, yes')
    await wait(110_000)
    expect(strip(card)).toHaveTextContent(LISTENING)
    await wait(10_000)
    await notListening(mic, card)
    expect(heldLine(card)).toBeNull()
    // The card stays, and Enter still sends.
    expect(screen.getByRole('dialog', { name: TASK_CARD })).toBe(card)
    await user.keyboard('{Enter}')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
  })

  it('a mic that fails stops it quietly: no problem shows, and Enter still sends', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    const card = await listening(mic)
    act(() => {
      mic.fail('blocked_browser')
    })
    await notListening(mic, card)
    expect(within(card).queryByRole('alert')).toBeNull()
    await user.keyboard('{Enter}')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
  })
})

describe('one mic at a time', () => {
  it('V’s change lets the card’s mic go first, and the card listens again once it is made', async () => {
    vi.useFakeTimers(CLOCK)
    const change = 'make it send them the floor plan'
    const { mic, user, posts, othersOpen } = show({
      answers: {
        [change]: command({
          action: 'change',
          read_back: 'Change what to do.',
          change: { box: 'subject', value: 'Send Sample Logistics the floor plan', day: null },
        }),
      },
    })
    const card = await listening(mic)
    await user.keyboard('v')
    // The card's own tool is let go before V's starts: never two at once.
    await waitFor(() => {
      expect(mic.tools).toHaveLength(2)
    })
    expect(mic.tools[0]?.aborted || mic.tools[0]?.stopped).toBe(true)
    expect(strip(card)).toBeNull()
    await waitFor(() => {
      expect(mic.tools[1]?.started).toBe(true)
    })
    expect(mic.live()).toBe(1)
    act(() => {
      mic.say(change)
    })
    await wait(TIMES.pause)
    await waitFor(() => {
      expect(within(card).getByRole('textbox', { name: 'What to do' })).toHaveValue(
        'Send Sample Logistics the floor plan',
      )
    })
    // V's change is made and its mic let go: the card listens again, with a mic of its own.
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING)
    })
    await waitFor(() => {
      expect(mic.tools).toHaveLength(3)
    })
    await waitFor(() => {
      expect(mic.tools[2]?.started).toBe(true)
    })
    expect(mic.live()).toBe(1)
    await say(mic, 'send it')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
    await wait(HOLD)
    await waitFor(() => {
      expect(posts(API.tasks)).toHaveLength(1)
    })
    expect(posts(API.tasks)[0]?.body).toMatchObject({
      subject: 'Send Sample Logistics the floor plan',
    })
    // Each mic started with no other open: the card's, V's, then the card's again.
    expect(othersOpen).toEqual([0, 0, 0])
  })

  it('a box’s own mic holds it back while its mic card is open, and it listens again after', async () => {
    asLaptop()
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show()
    mic.install()
    const card = await listening(mic)
    const more = within(card).getByRole('textbox', { name: 'More words' })
    const boxMic = more.parentElement?.querySelector<HTMLElement>('[data-slot=note-mic]')
    expect(boxMic).toBeTruthy()
    await user.click(boxMic as HTMLElement)
    const micCard = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-slot=mic-card]')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    await waitFor(() => {
      expect(strip(card)).toBeNull()
    })
    expect(heldLine(card)).toHaveClass('invisible')
    expect(mic.tools[0]?.aborted || mic.tools[0]?.stopped).toBe(true)
    // Only the box's mic is open.
    await waitFor(() => {
      expect(mic.live()).toBe(1)
    })
    expect(micCard).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(document.querySelector('[data-slot=mic-card]')).toBeNull()
    })
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING)
    })
    await waitFor(() => {
      expect(mic.tools).toHaveLength(2)
    })
    await waitFor(() => {
      expect(mic.live()).toBe(1)
    })
  })
})

describe('the strip, and Enter', () => {
  it('says "Listening. Say \'send it\', or press Enter.", with no countdown, and a screen reader hears it once with the card', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic } = show()
    const card = await listening(mic)
    const shown = strip(card) as HTMLElement
    expect(shown).toHaveTextContent(LISTENING)
    expect(shown.querySelector('[data-slot=countdown-bar]')).toBeNull()
    // Said with the card, as its description: not a live region, so it is said once.
    expect(card).toHaveAccessibleDescription(LISTENING)
    expect(shown.closest('[aria-live]')).toBeNull()
    expect(shown.querySelector('[role=status], [role=alert]')).toBeNull()
    // Still there, unchanged, a minute on: it counts nothing down.
    await wait(60_000)
    expect(strip(card)).toHaveTextContent(LISTENING)
  })

  it('in touch mode, it names the button to tap instead of Enter, whose key hint the card hides', async () => {
    vi.useFakeTimers(CLOCK)
    asPhone()
    const { mic } = show()
    const card = await screen.findByRole('dialog', { name: TASK_CARD })
    await waitFor(() => {
      expect(strip(card)).toHaveTextContent(LISTENING_TOUCH)
    })
    await waitFor(() => {
      expect(mic.tools.at(-1)?.started).toBe(true)
    })
    expect(card).toHaveAccessibleDescription(LISTENING_TOUCH)
    expect(within(card).getByRole('button', { name: 'Add task' })).toBeInTheDocument()
  })

  it('Enter does nothing for the first half second, then sends, while it listens', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = show({ times: { guard: 500 } })
    const card = await screen.findByRole('dialog', { name: TASK_CARD })
    await waitFor(() => {
      expect(within(card).getByRole('button', { name: 'Add task' })).toHaveFocus()
    })
    await user.keyboard('{Enter}')
    notSending(card)
    await wait(500)
    await waitFor(() => {
      expect(mic.tools.at(-1)?.started).toBe(true)
    })
    expect(strip(card)).toHaveTextContent(LISTENING)
    await user.keyboard('{Enter}')
    expect(await screen.findByText(SENDING)).toBeInTheDocument()
  })

  it('a typed command never listens', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic } = show({ source: 'typed' })
    const card = await screen.findByRole('dialog', { name: TASK_CARD })
    await within(card).findByRole('button', { name: 'Add task' })
    await wait(500)
    expect(strip(card)).toBeNull()
    expect(mic.tools).toHaveLength(0)
  })
})
