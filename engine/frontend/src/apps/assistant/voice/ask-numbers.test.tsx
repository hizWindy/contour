/**
 * Ask your numbers in the Assistant (PLAN-V35 T5-5, choice 36), typed and said, against a fake
 * server, a fake mic and the browser's speech service played by the test, at a laptop's width
 * (1440px) and a phone's (390px). The command's answer is a fixture: the fake backend has no fake
 * Claude for the Assistant's sort.
 *
 * - an answered question opens a small card to read: the number, its lines and a link to its
 *   report. It has no Send, and nothing is posted anywhere;
 * - a question off the list says what can be asked, and a pick asks it by its key;
 * - no access, switched off, too many at once and failed say the server's line;
 * - Close and Esc close it, and it takes no turns of a conversation.
 *
 * Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { NumbersAnswer } from '@/api/hooks/report-helpers'
import type { AssistantCommand, CallNoteOptions } from '@/api/types'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import {
  ANSWERED,
  FAILED,
  LIMIT,
  NO_ACCESS,
  NOT_ON_LIST,
  OFF,
  QUESTIONS,
} from '@/apps/dashboards/helper-fixtures'
import { mockApi, type Call } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { cardShownOf, closeCard, openedCard } from '../card/store'
import VoiceBar from './bar'
import type { Times } from './bar-session'
import { handOver } from './hand-over'
import { setKeepListening } from './keep-listening'
import { closeVoiceBar, openVoiceBar } from './store'

const OPTIONS = '/api/v1/companies/call-notes/options'
const COMMAND = '/api/v1/companies/assistant/command'
const ASK = '/api/v1/dashboards/ask'
const BAR = 'Speak to the Assistant'
const CARD = 'Ask your numbers'
const SAID = 'How many first meetings have we booked?'

/** No wait ends the talk by itself here: the buttons do. */
const QUIET: Partial<Times> = {
  pause: 600_000,
  longPause: 600_000,
  firstWords: 600_000,
  limit: 600_000,
}

function options(): CallNoteOptions {
  return {
    enabled: true,
    ai_enabled: true,
    sending_ready: true,
    waiting_for: null,
    outcomes: ['Connected', 'No answer'],
    fields: [],
    soft_seconds: 180,
    max_chars: 6000,
    voice_tool: 'browser_service',
  }
}

/** The command step's answer for a numbers question: Reporting's answer rides on it. */
function askNumbers(numbers: NumbersAnswer | null): AssistantCommand {
  return {
    action: 'ask_numbers',
    read_back: numbers?.text ?? 'Ask your numbers has nothing to say.',
    company: null,
    person: null,
    meeting: null,
    note_text: null,
    task: null,
    email: null,
    open: null,
    change: null,
    unsure: null,
    numbers,
  }
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>
}

function openBar(answer: AssistantCommand, picked: NumbersAnswer = ANSWERED) {
  const mic = new FakeMic()
  const calls = mockApi({ [OPTIONS]: options(), [COMMAND]: answer, [ASK]: picked })
  const view = renderWithProviders(
    <>
      <VoiceBar env={mic.env()} makeTool={mic.tool} times={QUIET} />
      <Where />
    </>,
    { queryClient: createTestQueryClient(), route: '/assistant' },
  )
  act(() => {
    openVoiceBar()
  })
  /** Everything but reads: a question for the command step, or one asked by its key. */
  const writes = (): Call[] => calls.filter((call) => call.method !== 'GET')
  return { mic, calls, writes, ...view }
}

async function listening(): Promise<HTMLElement> {
  const found = await screen.findByRole('dialog', { name: BAR })
  await waitFor(() => {
    expect(found.querySelector('[data-slot=voice-title]')).toHaveTextContent('Listening')
  })
  return found
}

/** Says the words into the fake mic, then Done, as V does. */
async function say(view: ReturnType<typeof openBar>, words: string): Promise<void> {
  const found = await listening()
  act(() => {
    view.mic.say(words)
  })
  await view.user.click(within(found).getByRole('button', { name: /^Done/ }))
}

/** Types the words in the bar's text line, then Enter. */
async function type(view: ReturnType<typeof openBar>, words: string): Promise<void> {
  const found = await listening()
  await view.user.click(within(found).getByRole('button', { name: 'Type instead' }))
  const line = within(found).getByRole('textbox', { name: 'Type what to do' })
  await view.user.type(line, `${words}{Enter}`)
}

async function card(): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name: CARD }, { timeout: 5000 })
}

function where(): string {
  return screen.getByTestId('where').textContent ?? ''
}

// One command per turn, as the bar's own tests have it.
beforeEach(() => {
  setKeepListening(false)
})

afterEach(() => {
  act(() => {
    closeVoiceBar()
    closeCard()
    setKeepListening(true)
  })
})

describe.each([
  ['a laptop (1440px)', asLaptop],
  ['a phone (390px)', asPhone],
])('"How many first meetings have we booked?", on %s', (_width, size) => {
  it.each([
    ['typed', type],
    ['said', say],
  ] as const)('%s, the answer opens in a card to read, with nothing to send', async (how, give) => {
    size()
    const view = openBar(askNumbers(ANSWERED))
    await give(view, SAID)
    const found = await card()
    expect(found.querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^3$/)
    expect(found).toHaveTextContent('First meetings booked · Last 30 days · Whole team')
    expect(found).toHaveTextContent('First meetings booked: 3. Last 30 days, for the whole team.')
    expect(
      within(found)
        .getAllByRole('listitem')
        .map((line) => line.textContent),
    ).toEqual(ANSWERED.lines)
    expect(within(found).getByRole('link', { name: 'Open BD pipeline' })).toHaveAttribute(
      'href',
      '/reporting/bd',
    )
    // An answer to read: no Send, no Cancel, only Close.
    expect(within(found).queryByRole('button', { name: /Send/ })).toBeNull()
    expect(within(found).getByRole('button', { name: 'Close' })).toBeInTheDocument()
    // The only thing posted is the question to the command step. Nothing goes to HubSpot.
    expect(view.writes().map((call) => [call.path, call.body])).toEqual([
      [COMMAND, { text: SAID, source: how === 'typed' ? 'typed' : 'mic' }],
    ])
    // The bar is closed, and the card takes no turns of a conversation.
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: BAR })).toBeNull()
    })
    expect(cardShownOf(openedCard())).toBe('other')
  })

  it('a question off the list says what can be asked, and a pick asks it by its key', async () => {
    size()
    const view = openBar(askNumbers(NOT_ON_LIST))
    await type(view, 'What is the weather?')
    const found = await card()
    expect(found).toHaveTextContent(
      "I can't answer that yet. Pick one of the questions I can answer.",
    )
    const list = within(found).getByRole('region', { name: 'I can answer questions like…' })
    expect(within(list).getAllByRole('button')).toHaveLength(QUESTIONS.length)
    await view.user.click(within(list).getByRole('button', { name: SAID }))
    await waitFor(() => {
      expect(found.querySelector('[data-slot=numbers-value]')).toHaveTextContent(/^3$/)
    })
    expect(
      view.calls.filter((call) => call.path === ASK).map((call) => [call.method, call.body]),
    ).toEqual([['POST', { question: 'bd.first_meetings' }]])
    // Answered, the list gives way to the answer.
    expect(within(found).queryByRole('region', { name: 'I can answer questions like…' })).toBeNull()
  })

  it('the link opens the report, and the card closes', async () => {
    size()
    const view = openBar(askNumbers({ ...ANSWERED, scope: 'me', link: '/reporting/bd?scope=me' }))
    await type(view, SAID)
    const found = await card()
    await view.user.click(within(found).getByRole('link', { name: 'Open BD pipeline' }))
    await waitFor(() => {
      expect(where()).toBe('/reporting/bd?scope=me')
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: CARD })).toBeNull()
    })
  })
})

describe('Ask your numbers in the Assistant', () => {
  it.each([
    ['no_access', NO_ACCESS],
    ['off', OFF],
    ['failed', FAILED],
  ] as const)('%s says the server’s line, with no list', async (status, said) => {
    asLaptop()
    const view = openBar(askNumbers(said))
    await type(view, SAID)
    const found = await card()
    expect(found).toHaveTextContent(said.text)
    expect(found.querySelector(`[data-status=${status}]`)).not.toBeNull()
    expect(found.querySelector('[data-slot=numbers-value]')).toBeNull()
    expect(within(found).queryByRole('region', { name: 'I can answer questions like…' })).toBeNull()
  })

  it('too many at once still offers the list, which needs no AI', async () => {
    asPhone()
    const view = openBar(askNumbers(LIMIT))
    await type(view, SAID)
    const found = await card()
    expect(found).toHaveTextContent(LIMIT.text)
    expect(
      within(found).getByRole('region', { name: 'I can answer questions like…' }),
    ).toBeInTheDocument()
  })

  it('Close and Esc close the card', async () => {
    asLaptop()
    const view = openBar(askNumbers(ANSWERED))
    await type(view, SAID)
    await view.user.click(within(await card()).getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: CARD })).toBeNull()
    })
    expect(openedCard()).toBeNull()
  })

  it('Esc closes it too', async () => {
    asLaptop()
    const view = openBar(askNumbers(ANSWERED))
    await type(view, SAID)
    await card()
    await view.user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: CARD })).toBeNull()
    })
  })

  it('a command with no answer on it says its read-back in the bar, and opens no card', () => {
    const command = askNumbers(null)
    const after = handOver(
      { kind: 'command', command, words: SAID, source: 'typed' },
      { go: () => undefined },
    )
    expect(after).toEqual({
      kind: 'show',
      line: 'Ask your numbers has nothing to say.',
      unsure: null,
      again: false,
    })
    expect(openedCard()).toBeNull()
  })
})
