/**
 * "What's next on the Northwind deal?" (PLAN-V29 T5-6, choice 38), typed and said, against a fake
 * server, a fake mic and the browser's speech service played by the test, at a laptop's width
 * (1440px) and a phone's (390px):
 *
 * - a deal the command is sure of opens its page on the Deals tab, and the bar closes;
 * - several ask "Which Sample Freight Pty Ltd deal?" in a small card, red first, and a pick opens
 *   the one picked; a likely one is suggested, with Use it;
 * - none says why in the bar, with Try again; and without the Deals tick the bar says so.
 *
 * Made-up names only: Northwind Pty Ltd, Sample Freight Pty Ltd, Jo Sample, Sam Sample.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { queryKeys } from '@/api/query'
import type {
  AssistantCommand,
  AssistantDeal,
  AssistantDealHit,
  CallNoteOptions,
} from '@/api/types'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import { cardShownOf, closeCard, openedCard } from '../card/store'
import VoiceBar from './bar'
import type { Times } from './bar-session'
import { setKeepListening } from './keep-listening'
import { closeVoiceBar, openVoiceBar } from './store'

const OPTIONS = '/api/v1/companies/call-notes/options'
const COMMAND = '/api/v1/companies/assistant/command'
const BAR = 'Speak to the Assistant'
const SAID = "What's next on the Northwind deal?"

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

const NORTHWIND_FITOUT: AssistantDealHit = {
  id: '501',
  name: 'Northwind fitout',
  company: { key: '301', name: 'Northwind Pty Ltd' },
  stage: 'Qualified Deal',
  rating: 'red',
  top_flag: 'Not contacted for 3 months: the CFO',
  owner: 'Jo Sample',
}

/** Sample Freight Pty Ltd's three active deals, red first, as the Deals tab orders them. */
const FREIGHT: AssistantDealHit[] = [
  {
    id: '611',
    name: 'Freight head office',
    company: { key: '202', name: 'Sample Freight Pty Ltd' },
    stage: 'Qualified Deal',
    rating: 'red',
    top_flag: 'Close date passed',
    owner: 'Jo Sample',
  },
  {
    id: '612',
    name: 'Freight warehouse fitout',
    company: { key: '202', name: 'Sample Freight Pty Ltd' },
    stage: 'Design Engagement',
    rating: 'amber',
    top_flag: 'No next step',
    owner: 'Sam Sample',
  },
  {
    id: '613',
    name: 'Freight depot refresh',
    company: { key: '202', name: 'Sample Freight Pty Ltd' },
    stage: 'Strategy Proposal Request',
    rating: 'green',
    top_flag: null,
    owner: null,
  },
]

function openDeal(deal: AssistantDeal, change: Partial<AssistantCommand> = {}): AssistantCommand {
  return {
    action: 'open_deal',
    read_back: deal.found ? `Open ${deal.found.name}.` : 'Open a deal.',
    company: null,
    person: null,
    meeting: null,
    note_text: null,
    task: null,
    email: null,
    open: null,
    change: null,
    unsure: null,
    deal,
    ...change,
  }
}

const SURE = openDeal({ heard: 'Northwind', found: NORTHWIND_FITOUT, choices: [], level: 'sure' })

const WHICH = openDeal(
  { heard: 'Sample Freight', found: null, choices: FREIGHT, level: 'unsure' },
  {
    read_back: 'Which Sample Freight Pty Ltd deal?',
    unsure: 'Sample Freight Pty Ltd has 3 active deals. Pick one.',
  },
)

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}</p>
}

function openBar(answer: AssistantCommand, signIn: SignIn = { state: 'off' }) {
  const mic = new FakeMic()
  const calls = mockApi({ [OPTIONS]: options(), [COMMAND]: answer })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), signIn)
  const view = renderWithProviders(
    <>
      <VoiceBar env={mic.env()} makeTool={mic.tool} times={QUIET} />
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
  act(() => {
    openVoiceBar()
  })
  const commands = () => calls.filter((call) => call.path === COMMAND)
  return { mic, commands, ...view }
}

async function listening(): Promise<HTMLElement> {
  const found = await screen.findByRole('dialog', { name: BAR })
  await waitFor(() => {
    expect(found.querySelector('[data-slot=voice-title]')).toHaveTextContent('Listening')
  })
  return found
}

/** Says the words into the fake mic, then Done, as V does: for a mouse or a finger. */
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
])('"What\'s next on the Northwind deal?", on %s', (_width, size) => {
  it.each([
    ['typed', type],
    ['said', say],
  ] as const)('%s, it opens the deal on the Deals tab, and the bar closes', async (how, give) => {
    size()
    const view = openBar(SURE)
    await give(view, SAID)
    await waitFor(() => {
      expect(where()).toBe('/deals/501')
    })
    expect(view.commands().map((call) => call.body)).toEqual([
      { text: SAID, source: how === 'typed' ? 'typed' : 'mic' },
    ])
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: BAR })).toBeNull()
    })
    expect(openedCard()).toBeNull()
  })

  it.each([
    ['typed', type],
    ['said', say],
  ] as const)('%s, several deals ask which, red first, and a pick opens it', async (_how, give) => {
    size()
    const view = openBar(WHICH)
    await give(view, "What's next on the Sample Freight deal?")
    const card = await screen.findByRole(
      'dialog',
      { name: 'Which Sample Freight Pty Ltd deal?' },
      { timeout: 5000 },
    )
    const choices = within(card).getByRole('group', {
      name: 'Sample Freight Pty Ltd has 3 active deals. Pick one.',
    })
    const buttons = within(choices).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Freight head officeQualified Deal · Off track: Close date passed · Jo Sample',
      'Freight warehouse fitoutDesign Engagement · Needs a look: No next step · Sam Sample',
      'Freight depot refreshStrategy Proposal Request · On track',
    ])
    // It takes no turns of a conversation: a pick is a tap or a key.
    expect(cardShownOf(openedCard())).toBe('other')
    expect(where()).toBe('/assistant')

    const second = buttons[1]
    if (!second) throw new Error('Three deals expected')
    await view.user.click(second)
    await waitFor(() => {
      expect(where()).toBe('/deals/612')
    })
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Which Sample Freight Pty Ltd deal?' }),
      ).toBeNull()
    })
  })

  it('the arrow keys move between the deals, and Enter picks', async () => {
    size()
    const view = openBar(WHICH)
    await type(view, "What's next on the Sample Freight deal?")
    const card = await screen.findByRole(
      'dialog',
      { name: 'Which Sample Freight Pty Ltd deal?' },
      { timeout: 5000 },
    )
    const [first] = within(card).getAllByRole('button', { name: /^Freight/ })
    first?.focus()
    await view.user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    await waitFor(() => {
      expect(where()).toBe('/deals/613')
    })
  })

  it('a likely deal is suggested, and Use it opens it', async () => {
    size()
    const view = openBar(
      openDeal(
        { heard: 'North wind', found: NORTHWIND_FITOUT, choices: [], level: 'likely' },
        { unsure: 'You said "North wind".' },
      ),
    )
    await say(view, "What's next on the North wind deal?")
    const card = await screen.findByRole(
      'dialog',
      { name: 'Open Northwind fitout.' },
      { timeout: 5000 },
    )
    expect(within(card).getByText(/Northwind fitout, Northwind Pty Ltd\?/)).toBeInTheDocument()
    expect(within(card).getByText(/You said "North wind"\./)).toBeInTheDocument()
    expect(where()).toBe('/assistant')
    await view.user.click(within(card).getByRole('button', { name: /^Use it/ }))
    await waitFor(() => {
      expect(where()).toBe('/deals/501')
    })
  })

  it('Cancel closes the card and opens nothing', async () => {
    size()
    const view = openBar(WHICH)
    await type(view, "What's next on the Sample Freight deal?")
    const card = await screen.findByRole(
      'dialog',
      { name: 'Which Sample Freight Pty Ltd deal?' },
      { timeout: 5000 },
    )
    await view.user.click(within(card).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Which Sample Freight Pty Ltd deal?' }),
      ).toBeNull()
    })
    expect(where()).toBe('/assistant')
  })

  it('none says why in the bar, with Try again', async () => {
    size()
    const unsure = 'No active deal matches "Vitera". Say its company or its name again.'
    const view = openBar(
      openDeal({ heard: 'Vitera', found: null, choices: [], level: 'unsure' }, { unsure }),
    )
    await type(view, "What's next on the Vitera deal?")
    const found = await screen.findByRole('dialog', { name: BAR })
    await waitFor(() => {
      expect(found.querySelector('[data-slot=voice-answer]')).toHaveTextContent('Open a deal.')
    })
    expect(within(found).getByText(unsure)).toBeInTheDocument()
    expect(within(found).getByRole('button', { name: /^Try again/ })).toBeInTheDocument()
    expect(where()).toBe('/assistant')
    expect(openedCard()).toBeNull()
  })

  it('without the Deals tick, the bar says so in the access words', async () => {
    size()
    const access = "You don't have access to Deals. Ask the Platform admin to turn it on."
    const view = openBar({
      ...openDeal({ heard: '', found: null, choices: [], level: 'unsure' }),
      action: 'unknown',
      read_back:
        'The Assistant can make a pre-read, log a call, add a task, email teammates, research a company or open a page.',
      deal: null,
      unsure: access,
    })
    await say(view, SAID)
    const found = await screen.findByRole('dialog', { name: BAR })
    await waitFor(() => {
      expect(found).toHaveTextContent(access)
    })
    expect(where()).toBe('/assistant')
  })
})
