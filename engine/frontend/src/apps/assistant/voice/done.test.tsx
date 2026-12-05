/**
 * Done, with Enter (PLAN-V33 T2-2, choices 9 and 10): while the bar listens, Done is its one Navy
 * button and Enter is its key. It ends one command at once, with every word heard, and the card
 * opens. In a conversation it ends the turn and the mic listens on; Stop, an outline button beside
 * it, ends the conversation. Enter keeps its own job in a box, on a button, or with another dialog
 * or menu open, and comes before Today's own Enter. A quiet hint says so; on a phone, Done is 44px
 * tall at the bottom and the key caps hide. T2-3 (choice 11): the pause shows on Done, as a thin
 * bar, or the seconds with reduced motion, and a screen reader never hears a count. A fake mic and
 * a fake server; nothing real is sent. Made-up names only: Sample Logistics Pty Ltd, Jo Sample.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/api/query'
import type { AssistantCommand, AssistantCommandIn } from '@/api/types'
import { FakeMic } from '@/apps/companies/call-notes/mic/fake-mic'
import { mockApi } from '@/test/mock-api'
import { createTestQueryClient, renderWithProviders } from '@/test/render'
import { asPhone } from '@/test/screen'
import { API, CLOCK, command, options, SAM, taskCommand, teamEmail, write } from '../card/fixtures'
import { closeCard } from '../card/store'
import { TEST_NOW, today } from '../today/fixtures'
import TodayPage from '../today/index'
import VoiceBar from './bar'
import { TIMES, type Times } from './bar-session'
import { setKeepListening } from './keep-listening'
import { showOnScreen } from './on-screen'
import { closeVoiceBar, openVoiceBar } from './store'
import { PAUSE_OR_ENTER, PAUSE_OR_TAP } from './words'

const BAR = 'Speak to the Assistant'
const TODAY = '/api/v1/companies/assistant/today'
const TASK_CARD = 'Add a task for you: send Sample Logistics the quote, due Fri 27 Nov.'
/** An answer that opens nothing: the bar shows its line. */
const LINE = command({ action: 'unknown', read_back: 'The Assistant can open a page.' })
/** No pause ends a talk or a turn by itself here: Enter, Done and Stop do. */
const BY_HAND: Partial<Times> = {
  pause: 600_000,
  longPause: 600_000,
  firstWords: 600_000,
  limit: 600_000,
  quiet: 600_000,
  turn: 600_000,
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

interface Page {
  /** "Keep listening": a conversation. Off: one command per V. */
  keep?: boolean
  /** The command step's answer. Default: a task, so its card opens. */
  answer?: AssistantCommand
  /** More of the page around the bar. */
  extra?: ReactNode
  /** The waits. Default: none ends the talk by itself. */
  times?: Partial<Times>
}

/** A page with the voice bar on it and a fake server. */
function page({ keep = false, answer = taskCommand(), extra, times = BY_HAND }: Page = {}) {
  setKeepListening(keep)
  const mic = new FakeMic()
  const calls = mockApi({
    [API.options]: options(),
    [API.summary]: { to_confirm: 0, needs_look: 0, logged_today: 0 },
    [API.command]: answer,
    [API.taskPreview]: write(),
    [API.tasks]: write({ status: 'done' }),
    [API.emailPreview]: teamEmail(),
    [API.team]: [SAM],
    [TODAY]: today({ parts: ['calls'] }),
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(queryKeys.auth.me(), { state: 'off' })
  const view = renderWithProviders(
    <>
      {extra}
      <VoiceBar env={mic.env()} makeTool={mic.tool} times={times} />
      <Where />
    </>,
    { queryClient, route: '/assistant' },
  )
  /** The words that reached the command step, in order. */
  const texts = () =>
    calls
      .filter((call) => call.path === API.command && call.method === 'POST')
      .map((call) => (call.body as AssistantCommandIn).text)
  return { mic, texts, ...view }
}

/** Opens the bar and waits until it listens. */
async function listening() {
  act(() => {
    openVoiceBar()
  })
  const bar = await screen.findByRole('dialog', { name: BAR })
  await waitFor(() => {
    expect(title(bar)).toHaveTextContent('Listening')
  })
  return bar
}

function title(bar: HTMLElement): HTMLElement | null {
  return bar.querySelector<HTMLElement>('[data-slot=voice-title]')
}

/** The bar's buttons, by their names, in order: the key caps are left out. */
function names(bar: HTMLElement): string[] {
  return within(bar)
    .getAllByRole('button')
    .map((button) => button.textContent.replace(/(Esc|V|Enter)$/, '').trim())
}

afterEach(() => {
  act(() => {
    closeVoiceBar()
    closeCard()
    toast.dismiss()
  })
  showOnScreen(null)
  window.localStorage.clear()
  setKeepListening(true)
})

describe('Done ends one command at once (PLAN-V33 choice 9)', () => {
  it.each(['Enter', 'Done'])(
    '%s ends the talk, and the card opens with every word heard',
    async (how) => {
      const { mic, texts, user } = page()
      const bar = await listening()
      act(() => {
        mic.say('Add a task to send Sample Logistics')
        mic.hear('the quote on Friday')
      })
      if (how === 'Enter') await user.keyboard('{Enter}')
      else await user.click(within(bar).getByRole('button', { name: /^Done/ }))
      await waitFor(() => {
        expect(texts()).toEqual(['Add a task to send Sample Logistics the quote on Friday'])
      })
      expect(await screen.findByRole('dialog', { name: TASK_CARD })).toBeInTheDocument()
    },
  )

  it('a held Enter’s repeats never send the card that opens; a new Enter does', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic, user } = page()
    await listening()
    act(() => {
      mic.say('Add a task to send Sample Logistics the quote on Friday')
    })
    await user.keyboard('{Enter}')
    const card = await screen.findByRole('dialog', { name: TASK_CARD })
    // Past the card's first half second, when Enter sends.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    const focused = document.activeElement ?? card
    expect(card).toContainElement(focused as HTMLElement)
    // The key is still down: the browser repeats it, on the card now.
    fireEvent.keyDown(focused, { key: 'Enter', repeat: true })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(screen.queryByText('Adding the task in HubSpot')).toBeNull()
    expect(screen.getByRole('dialog', { name: TASK_CARD })).toBeInTheDocument()
    fireEvent.keyDown(focused, { key: 'Enter' })
    expect(await screen.findByText('Adding the task in HubSpot')).toBeInTheDocument()
  })

  it('V still ends it too, as before', async () => {
    const { mic, texts, user } = page({ answer: LINE })
    await listening()
    act(() => {
      mic.say('Open today')
    })
    await user.keyboard('v')
    await waitFor(() => {
      expect(texts()).toEqual(['Open today'])
    })
  })

  it('Enter before any word says nothing was heard, as Done does', async () => {
    const { texts, user } = page()
    const bar = await listening()
    await user.keyboard('{Enter}')
    expect(await within(bar).findByRole('alert')).toHaveTextContent("We didn't hear anything.")
    expect(texts()).toEqual([])
  })
})

describe('in a conversation (PLAN-V33 choice 9)', () => {
  it('Enter or Done ends the turn and the mic listens on; Stop ends the conversation', async () => {
    const { mic, texts, user } = page({ keep: true, answer: LINE })
    const bar = await listening()
    act(() => {
      mic.say('Open today')
    })
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(texts()).toEqual(['Open today'])
    })
    await waitFor(() => {
      expect(bar.querySelector('[data-slot=voice-line]')).toHaveTextContent(
        'The Assistant can open a page.',
      )
    })
    expect(title(bar)).toHaveTextContent('Listening')
    expect(mic.live()).toBe(1)

    act(() => {
      mic.say('Open call logs')
    })
    await user.click(within(bar).getByRole('button', { name: /^Done/ }))
    await waitFor(() => {
      expect(texts()).toEqual(['Open today', 'Open call logs'])
    })
    expect(mic.live()).toBe(1)
    expect(mic.tools).toHaveLength(1)

    // With nothing said since, Done sends nothing, and it listens on.
    await user.keyboard('{Enter}')
    expect(texts()).toHaveLength(2)
    expect(title(bar)).toHaveTextContent('Listening')

    act(() => {
      mic.say('Open meetings')
    })
    await user.click(within(bar).getByRole('button', { name: /^Stop/ }))
    await waitFor(() => {
      expect(texts()).toEqual(['Open today', 'Open call logs', 'Open meetings'])
    })
    await waitFor(() => {
      expect(mic.live()).toBe(0)
    })
  })
})

describe('Enter keeps its own job where something else wants it (PLAN-V33 choice 10)', () => {
  it('in a box', async () => {
    const { texts, user } = page({ extra: <input aria-label="Notes" /> })
    const bar = await listening()
    const box = screen.getByRole('textbox', { name: 'Notes' })
    await user.click(box)
    await user.keyboard('Jo Sample{Enter}')
    expect(box).toHaveValue('Jo Sample')
    expect(title(bar)).toHaveTextContent('Listening')
    expect(texts()).toEqual([])
  })

  it('on a focused button, which is pressed', async () => {
    const pressed = vi.fn<() => void>()
    const { mic, texts, user } = page({
      extra: (
        <button type="button" onClick={pressed}>
          Save
        </button>
      ),
    })
    const bar = await listening()
    act(() => {
      mic.say('Open today')
    })
    screen.getByRole('button', { name: 'Save' }).focus()
    await user.keyboard('{Enter}')
    expect(pressed).toHaveBeenCalledTimes(1)
    expect(title(bar)).toHaveTextContent('Listening')
    expect(texts()).toEqual([])
  })

  it.each<[string, ReactNode]>([
    [
      'a menu',
      <div key="menu" role="menu" aria-label="More">
        <div role="menuitem" tabIndex={-1}>
          Copy
        </div>
      </div>,
    ],
    [
      'a dialog',
      <div key="dialog" role="dialog" aria-label="Settings">
        <p>Settings</p>
      </div>,
    ],
  ])('with %s open', async (_, extra) => {
    const { mic, texts, user } = page({ extra })
    const bar = await listening()
    act(() => {
      mic.say('Open today')
    })
    await user.keyboard('{Enter}')
    expect(title(bar)).toHaveTextContent('Listening')
    expect(texts()).toEqual([])
  })

  it.each(['Control', 'Shift', 'Alt', 'Meta'])('with %s held', async (key) => {
    const { mic, texts, user } = page()
    const bar = await listening()
    act(() => {
      mic.say('Open today')
    })
    await user.keyboard(`{${key}>}{Enter}{/${key}}`)
    expect(title(bar)).toHaveTextContent('Listening')
    expect(texts()).toEqual([])
  })
})

describe('on Today (PLAN-V33 choice 10)', () => {
  it.each([
    ['the active row has the focus', 'row'],
    ['nothing has the focus', 'page'],
  ])('Enter while listening ends the talk and opens no row: %s', async (_, focus) => {
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const { mic, texts, user } = page({ answer: LINE, extra: <TodayPage /> })
    await screen.findByRole('region', { name: 'Calls to confirm' })
    // J makes the first row active, as on Today: Enter would do its main button.
    await user.keyboard('j')
    const row = screen.getAllByRole('article')[0]
    expect(row).toHaveAttribute('aria-current', 'true')
    const bar = await listening()
    act(() => {
      mic.say('Open today')
    })
    // The rep looks back at the page while the bar listens.
    if (focus === 'row') row.focus()
    else (document.activeElement as HTMLElement | null)?.blur()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(texts()).toEqual(['Open today'])
    })
    await waitFor(() => {
      expect(bar.querySelector('[data-slot=voice-answer]')).not.toBeNull()
    })
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/assistant$/)
  })

  it('a held Enter’s repeats open no row after the talk ends', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: TEST_NOW })
    const { mic, texts, user } = page({ answer: LINE, extra: <TodayPage /> })
    await screen.findByRole('region', { name: 'Calls to confirm' })
    await user.keyboard('j')
    const row = screen.getAllByRole('article')[0]
    await listening()
    act(() => {
      mic.say('Open today')
    })
    row.focus()
    // Down, held (two repeats), then up.
    await user.keyboard('{Enter>3}')
    await waitFor(() => {
      expect(texts()).toEqual(['Open today'])
    })
    await user.keyboard('{/Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/assistant$/)
  })
})

describe('the buttons (PLAN-V33 choice 9)', () => {
  it.each<[string, boolean, string[]]>([
    ['one command', false, ['Type instead', 'Cancel', 'Done']],
    ['a conversation', true, ['Type instead', 'Cancel', 'Stop', 'Done']],
  ])('%s: in order, and one Navy button, Done', async (_, keep, order) => {
    page({ keep })
    const bar = await listening()
    expect(names(bar)).toEqual(order)
    const navy = bar.querySelectorAll('[data-slot=button][data-variant=default]')
    expect(navy).toHaveLength(1)
    const done = within(bar).getByRole('button', { name: /^Done/ })
    expect(navy[0]).toBe(done)
    // Enter is Done's key; V too in one command, as before. In a conversation V is Stop's.
    expect(done).toHaveAttribute('aria-keyshortcuts', keep ? 'Enter' : 'Enter V')
    expect(within(done).getByText('Enter')).toHaveAttribute('data-slot', 'kbd')
    if (keep) {
      const stop = within(bar).getByRole('button', { name: /^Stop/ })
      expect(stop).toHaveAttribute('data-variant', 'outline')
      expect(stop).toHaveAttribute('aria-keyshortcuts', 'V')
    }
  })

  it('a quiet hint says how the talk ends, while it listens', async () => {
    const { user } = page()
    const bar = await listening()
    const hint = bar.querySelector<HTMLElement>('[data-slot=voice-hint]')
    expect(hint).toHaveClass('text-caption', 'text-muted-foreground')
    expect(within(bar).getByText(PAUSE_OR_ENTER)).toHaveClass('touch:hidden')
    expect(within(bar).getByText(PAUSE_OR_TAP)).toHaveClass('hidden', 'touch:inline')
    // Not on the text line: Enter sends there.
    await user.click(within(bar).getByRole('button', { name: 'Type instead' }))
    expect(bar.querySelector('[data-slot=voice-hint]')).toBeNull()
  })

  it('on a phone, Done is 44px tall at the bottom, and the key caps hide', async () => {
    asPhone()
    page({ keep: true })
    const bar = await listening()
    const done = within(bar).getByRole('button', { name: /^Done/ })
    expect(done).toHaveClass('touch:h-11')
    for (const button of within(bar).getAllByRole('button')) {
      expect(button).toHaveClass('touch:h-11')
    }
    // The bar sits at the bottom of the screen, and Done is its last button, where a thumb is.
    expect(bar).toHaveClass('fixed', 'bottom-[max(1rem,env(safe-area-inset-bottom))]')
    expect(within(bar).getAllByRole('button').at(-1)).toBe(done)
    const caps = bar.querySelectorAll('[data-slot=kbd]')
    expect(caps.length).toBeGreaterThanOrEqual(3)
    for (const cap of caps) expect(cap).toHaveClass('touch:hidden')
  })
})

describe('the pause you can see (PLAN-V33 T2-3, choice 11)', () => {
  /** The plan's two pauses, and nothing else ends the talk by itself. */
  const PAUSES: Partial<Times> = { ...BY_HAND, pause: TIMES.pause, longPause: TIMES.longPause }

  function done(bar: HTMLElement): HTMLElement {
    return within(bar).getByRole('button', { name: 'Done' })
  }

  async function wait(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  it.each([
    ['one command', false],
    ['a conversation', true],
  ])(
    '%s: while you are quiet, a thin bar on Done empties over the wait in force, and fills back when words come',
    async (_, keep) => {
      vi.useFakeTimers(CLOCK)
      const { mic } = page({ keep, answer: LINE, times: PAUSES })
      const bar = await listening()
      // No word yet: no pause counts.
      expect(bar.querySelector('[data-slot=voice-pause]')).toBeNull()
      await act(async () => {
        mic.say('Log a call with')
        await Promise.resolve()
      })
      // Words that sound unfinished: 4 seconds, along Done's foot, light on Navy.
      const long = done(bar).querySelector<HTMLElement>('[data-slot=voice-pause]')
      expect(long).toHaveAttribute('data-ms', String(TIMES.longPause))
      expect(long).toHaveAttribute('aria-hidden', 'true')
      expect(long).toHaveClass('absolute', 'inset-x-0', 'bottom-0')
      const first = long?.querySelector('[data-slot=countdown-bar]')
      expect(first).toHaveClass('bg-primary-foreground')
      await wait(1000)
      await act(async () => {
        mic.say('Northwind')
        await Promise.resolve()
      })
      // Words came: it is drawn afresh, full, for the 2 seconds of words that sound finished.
      const short = done(bar).querySelector<HTMLElement>('[data-slot=voice-pause]')
      expect(short).toHaveAttribute('data-ms', String(TIMES.pause))
      const again = short?.querySelector('[data-slot=countdown-bar]')
      expect(again).not.toBeNull()
      expect(again).not.toBe(first)
      // The pause ends the talk (or the turn), and the bar goes with it.
      await wait(TIMES.pause)
      expect(bar.querySelector('[data-slot=voice-pause]')).toBeNull()
    },
  )

  it('with reduced motion, the seconds show as a number, and no bar moves', async () => {
    vi.useFakeTimers(CLOCK)
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }))
    const { mic } = page({ answer: LINE, times: PAUSES })
    const bar = await listening()
    await act(async () => {
      mic.say('Log a call with')
      await Promise.resolve()
    })
    const seconds = (): HTMLElement | null =>
      done(bar).querySelector<HTMLElement>('[data-slot=voice-pause-seconds]')
    expect(seconds()).toHaveTextContent(/^4$/)
    expect(seconds()).toHaveAttribute('aria-hidden', 'true')
    expect(bar.querySelector('[data-slot=countdown-bar]')).toBeNull()
    await wait(1000)
    expect(seconds()).toHaveTextContent(/^3$/)
    await act(async () => {
      mic.say('Northwind')
      await Promise.resolve()
    })
    // Words came: the count starts again, from the wait in force.
    expect(seconds()).toHaveTextContent(/^2$/)
    await wait(1000)
    expect(seconds()).toHaveTextContent(/^1$/)
  })

  it('a screen reader hears "Listening" once, and never a count', async () => {
    vi.useFakeTimers(CLOCK)
    const { mic } = page({ answer: LINE, times: PAUSES })
    const bar = await listening()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent(/^Listening$/)
    await act(async () => {
      mic.say('Log a call with')
      await Promise.resolve()
    })
    await wait(1000)
    expect(status).toHaveTextContent(/^Listening$/)
    // Done keeps its name: the bar and the seconds are hidden from a screen reader.
    expect(done(bar)).toHaveAccessibleName('Done')
    for (const part of bar.querySelectorAll('[data-slot=voice-pause], [data-slot=countdown-bar]')) {
      expect(part.closest('[aria-hidden=true]')).not.toBeNull()
    }
  })
})
