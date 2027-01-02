/**
 * The "AI is working" piece (PLAN-V31 T2-1): its four states (waiting, working, done and failed),
 * the one line a screen reader hears for each change, its words, and that it brings no motion of
 * its own. jsdom draws nothing, so these prove what can be read.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Button } from '@/components/ui/button'
import { renderWithProviders } from '@/test/render'
import { AiWorking, type AiWorkingProps } from './ai-working'
import {
  AI_TASKS,
  AI_VERBS,
  AI_WORK_STATES,
  aiTask,
  aiTitle,
  CAN_LEAVE,
  doingCount,
  doneWords,
  FAILED_FALLBACK,
  readingNow,
  runningTitle,
  stepWords,
  usualTime,
} from './words'

const TASK = aiTask('deal_review', 'Northwind')
const STEPS = "How reviewing Northwind's deal is going"
const INCOMPLETE = "Claude's answer came back incomplete. Review it again."

type Moment = Omit<AiWorkingProps, 'verb' | 'subject' | 'steps'>

function piece(moment: Moment) {
  return <AiWorking {...TASK} {...moment} />
}

function show(moment: Moment) {
  return renderWithProviders(piece(moment))
}

const titleText = () => document.querySelector('[data-slot=ai-working-title]')?.textContent
const liveLine = () => document.querySelector('[data-slot=ai-working-live]')?.textContent ?? ''
const stepStates = () =>
  within(screen.getByRole('list', { name: STEPS }))
    .getAllByRole('listitem')
    .map((item) => item.dataset.state)

/** How many sentences a line holds. */
function sentences(text: string): number {
  return text.match(/[.!?](?:\s|$)/g)?.length ?? 0
}

describe('waiting', () => {
  it('says what will start, shows no step under way, and the wait for Claude', () => {
    show({ state: 'waiting', ahead: 2, usualSeconds: 20, canLeave: true })
    expect(titleText()).toBe("Waiting to start reviewing Northwind's deal")
    expect(stepStates()).toEqual(['waiting', 'waiting', 'waiting'])
    expect(screen.getByText('Usually about 20 seconds.')).toBeInTheDocument()
    expect(screen.getByText(CAN_LEAVE)).toBeInTheDocument()
    // The wait is read like any other line here: the piece says it in its own one line.
    expect(screen.getByText('Waiting for Claude: 2 ahead of you.')).not.toHaveAttribute(
      'aria-hidden',
    )
    expect(liveLine()).toBe("Waiting to start reviewing Northwind's deal, with 2 ahead of you.")
  })

  it('keeps the steps already done, with none in progress', () => {
    show({ state: 'waiting', stage: 1, ahead: 1 })
    expect(stepStates()).toEqual(['done', 'waiting', 'waiting'])
  })
})

describe('working', () => {
  it('says the verb and the subject, what AI is doing now, and the step in progress', () => {
    show({ state: 'working', stage: 1, now: 'Reading 12 news items', usualSeconds: 20 })
    expect(titleText()).toBe("Reviewing Northwind's deal")
    expect(screen.getByText('Reading 12 news items')).toBeInTheDocument()
    expect(stepStates()).toEqual(['done', 'now', 'waiting'])
    expect(screen.getByText('Usually about 20 seconds.')).toBeInTheDocument()
  })

  it('keeps the last step in progress until the work is done', () => {
    const { rerender } = show({ state: 'working', stage: 2 })
    expect(stepStates()).toEqual(['done', 'done', 'now'])
    // Every step done, but not finished yet (like call prep checking its script).
    rerender(piece({ state: 'working', stage: 3 }))
    expect(stepStates()).toEqual(['done', 'done', 'now'])
    rerender(piece({ state: 'working', stage: 0 }))
    expect(stepStates()).toEqual(['now', 'waiting', 'waiting'])
  })

  it('says nothing about time without a usual time, nor about leaving unless told', () => {
    show({ state: 'working', stage: 0, usualSeconds: null })
    expect(screen.queryByText(/Usually/)).not.toBeInTheDocument()
    expect(screen.queryByText(CAN_LEAVE)).not.toBeInTheDocument()
    expect(screen.queryByText(/Waiting for Claude/)).not.toBeInTheDocument()
  })

  it('shows no trail for work with no steps', () => {
    renderWithProviders(
      <AiWorking
        state="working"
        verb="Checking"
        subject="Northwind's website"
        now="Reading the about page"
      />,
    )
    expect(titleText()).toBe("Checking Northwind's website")
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByText('Reading the about page')).toBeInTheDocument()
  })
})

describe('done', () => {
  it('fills every step, and drops what was only true while it ran', () => {
    show({
      state: 'done',
      stage: 3,
      now: 'Reading 12 news items',
      usualSeconds: 20,
      canLeave: true,
      ahead: 1,
    })
    expect(titleText()).toBe("Finished reviewing Northwind's deal")
    expect(stepStates()).toEqual(['done', 'done', 'done'])
    expect(screen.queryByText('Reading 12 news items')).not.toBeInTheDocument()
    expect(screen.queryByText(/Usually/)).not.toBeInTheDocument()
    expect(screen.queryByText(CAN_LEAVE)).not.toBeInTheDocument()
    expect(screen.queryByText(/Waiting for Claude/)).not.toBeInTheDocument()
  })
})

describe('failed', () => {
  it('stops at the step in progress, says why in plain words, and holds the retry button', async () => {
    const again = vi.fn()
    const { user } = show({
      state: 'failed',
      stage: 1,
      reason: INCOMPLETE,
      usualSeconds: 20,
      canLeave: true,
      retry: (
        <Button type="button" variant="outline" size="sm" onClick={again}>
          Review again
        </Button>
      ),
    })
    expect(titleText()).toBe("Couldn't finish reviewing Northwind's deal")
    expect(stepStates()).toEqual(['done', 'stopped', 'waiting'])
    expect(screen.getByText(INCOMPLETE)).toBeInTheDocument()
    expect(screen.queryByText(/Usually/)).not.toBeInTheDocument()
    expect(screen.queryByText(CAN_LEAVE)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Review again' }))
    expect(again).toHaveBeenCalledOnce()
  })

  it('gives the general words when the server gave none', () => {
    show({ state: 'failed', stage: 0, reason: '  ' })
    expect(stepStates()).toEqual(['stopped', 'waiting', 'waiting'])
    expect(screen.getByText(FAILED_FALLBACK)).toBeInTheDocument()
    expect(FAILED_FALLBACK).toBe(
      'Something went wrong on our side. Try again. If it happens again, tell an admin.',
    )
  })
})

describe('what a screen reader hears', () => {
  it('has one live part, and the trail and the wait line keep quiet', () => {
    const { container } = show({ state: 'working', stage: 1, ahead: 2 })
    // Inside the piece: the test's wrapper has a toast host with a live part of its own.
    const work = container.querySelector('[data-slot=ai-working]')
    const live = work?.querySelectorAll('[aria-live], [role=status], [role=alert]') ?? []
    expect(live).toHaveLength(1)
    expect(live[0]).toHaveAttribute('aria-live', 'polite')
    expect(live[0]).toHaveAttribute('aria-atomic', 'true')
  })

  it('says one sentence for each change, and nothing for a count that only moves on', () => {
    const heard: string[] = []
    const listen = () => {
      heard.push(liveLine())
    }
    const { rerender } = show({ state: 'waiting' })
    listen()
    rerender(piece({ state: 'waiting', ahead: 2 }))
    listen()
    rerender(piece({ state: 'waiting', ahead: 1 })) // a falling queue: not said again
    listen()
    rerender(piece({ state: 'working', stage: 0 }))
    listen()
    rerender(piece({ state: 'working', stage: 1 }))
    listen()
    rerender(piece({ state: 'working', stage: 1, now: 'Reading 12 news items' }))
    listen()
    rerender(piece({ state: 'working', stage: 1, now: 'Reading 13 news items' })) // moves on
    listen()
    rerender(piece({ state: 'working', stage: 2, now: 'Writing 3 next steps' }))
    listen()
    rerender(piece({ state: 'failed', stage: 2, reason: INCOMPLETE }))
    listen()
    rerender(piece({ state: 'working', stage: 0 }))
    listen()
    rerender(piece({ state: 'done', stage: 3 }))
    listen()

    expect(heard).toEqual([
      "Waiting to start reviewing Northwind's deal.",
      'Waiting for Claude: 2 ahead of you.',
      'Waiting for Claude: 2 ahead of you.',
      "Reviewing Northwind's deal.",
      'Checking HubSpot.',
      'Reading 12 news items.',
      'Reading 12 news items.',
      'Writing 3 next steps.',
      "Couldn't finish reviewing Northwind's deal.",
      "Reviewing Northwind's deal.",
      "Finished reviewing Northwind's deal.",
    ])
    for (const line of heard) expect(sentences(line), line).toBe(1)
  })

  it("says a new step's own words when what AI is doing now hasn't changed yet", () => {
    const { rerender } = show({ state: 'working', stage: 1, now: 'Reading 12 news items' })
    rerender(piece({ state: 'working', stage: 2, now: 'Reading 12 news items' }))
    expect(liveLine()).toBe('Writing the review.')
  })

  it('has no live part where the page says its own line for the work', () => {
    const { container } = show({ state: 'working', stage: 1, ahead: 2, announce: false })
    const work = container.querySelector('[data-slot=ai-working]')
    expect(work?.querySelectorAll('[aria-live], [role=status], [role=alert]')).toHaveLength(0)
    // Everything is still there to read, in order.
    expect(titleText()).toBe("Reviewing Northwind's deal")
    expect(screen.getByText('Waiting for Claude: 2 ahead of you.')).toBeInTheDocument()
  })

  it("can be a part's own heading, and name it", () => {
    const { container } = renderWithProviders(
      <section aria-labelledby="research-title">
        <AiWorking
          {...aiTask('research', 'Northwind')}
          state="working"
          titleAs="h2"
          titleId="research-title"
        />
      </section>,
    )
    expect(
      screen.getByRole('heading', { level: 2, name: 'Researching Northwind' }),
    ).toHaveAttribute('data-slot', 'ai-working-title')
    expect(screen.getByRole('region', { name: 'Researching Northwind' })).toBe(
      container.querySelector('section'),
    )
  })

  it('says nothing new when nothing changed', () => {
    const { rerender } = show({ state: 'working', stage: 1, now: 'Reading 12 news items' })
    rerender(piece({ state: 'working', stage: 1, now: 'Reading 13 news items' }))
    const before = liveLine()
    rerender(piece({ state: 'working', stage: 1, now: 'Reading 13 news items' }))
    expect(liveLine()).toBe(before)
  })
})

describe('the words', () => {
  it('has the five verbs, and never says Loading for AI work', () => {
    expect(AI_VERBS).toEqual(['Researching', 'Reviewing', 'Writing', 'Checking', 'Reading'])
    const words = [
      ...Object.values(AI_TASKS).flatMap((task) => [task.verb, ...task.steps, task.subject('X')]),
      ...AI_VERBS.flatMap((verb) => AI_WORK_STATES.map((state) => aiTitle(state, verb, 'X'))),
    ]
    for (const word of words) expect(word).not.toMatch(/loading/i)
    for (const task of Object.values(AI_TASKS)) expect(AI_VERBS).toContain(task.verb)
  })

  it('says the title for each state with one rule', () => {
    expect(AI_WORK_STATES.map((state) => aiTitle(state, 'Writing', 'the pre-read'))).toEqual([
      'Waiting to start writing the pre-read',
      'Writing the pre-read',
      'Finished writing the pre-read',
      "Couldn't finish writing the pre-read",
    ])
  })

  it('says about how long it usually takes, rounded, or nothing', () => {
    for (const none of [null, undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(usualTime(none)).toBeNull()
    }
    expect(usualTime(4)).toBe('Usually a few seconds.')
    expect(usualTime(12)).toBe('Usually about 10 seconds.')
    expect(usualTime(22)).toBe('Usually about 20 seconds.')
    expect(usualTime(57)).toBe('Usually about 55 seconds.')
    expect(usualTime(59)).toBe('Usually about a minute.')
    expect(usualTime(89)).toBe('Usually about a minute.')
    expect(usualTime(90)).toBe('Usually about 2 minutes.')
    expect(usualTime(150)).toBe('Usually about 3 minutes.')
  })

  it('makes what AI is doing now from a count', () => {
    expect(doingCount('Reading', 12, 'news item')).toBe('Reading 12 news items')
    expect(doingCount('Reading', 1, 'news item')).toBe('Reading 1 news item')
    expect(doingCount('Checking', 1200, 'company', 'companies')).toBe('Checking 1,200 companies')
  })

  it("gives each task's verb, subject and steps to spread on the piece", () => {
    expect(aiTask('deal_review', 'Northwind')).toEqual({
      verb: 'Reviewing',
      subject: "Northwind's deal",
      steps: ['Reading the deal', 'Checking HubSpot', 'Writing the review'],
    })
    expect(aiTask('pre_read', 'Northwind').steps).toEqual([
      'Reading HubSpot',
      'Writing the summaries',
      'Ready for you to check',
    ])
    expect(aiTask('call_notes', 'Northwind').steps).toEqual(['Reading the note', 'Sorting it'])
  })

  it('names the three a person can start of the helpers of their own week (PLAN-V41)', () => {
    const named = [
      ['week_summary', 'the week of 4 January'],
      ['thank_you', 'Jo Sample'],
      ['day_plan', 'Tuesday 5 January'],
    ] as const
    expect(named.map(([kind, name]) => runningTitle(kind, name))).toEqual([
      'Writing your summary for the week of 4 January',
      'Writing the thank-you email to Jo Sample',
      'Writing your plan for Tuesday 5 January',
    ])
    expect(named.map(([kind, name]) => doneWords(kind, 'ready', name))).toEqual([
      "Week's summary ready: the week of 4 January",
      'Thank-you email ready: Jo Sample',
      'Day plan ready: Tuesday 5 January',
    ])
    // The server counts 2 steps for each, so the list says which one is under way.
    expect(named.map(([kind]) => stepWords(kind, 1, 2))).toEqual([
      'Step 2 of 2: Writing the summary',
      'Step 2 of 2: Writing the email',
      'Step 2 of 2: Putting them in order',
    ])
  })

  it('names research and Lead Finder runs, which count no steps (T2-3)', () => {
    expect(aiTask('research', 'Northwind')).toEqual({
      verb: 'Researching',
      subject: 'Northwind',
      steps: [],
    })
    expect(aiTask('lead_finder_run', 'new leads in Perth')).toEqual({
      verb: 'Researching',
      subject: 'new leads in Perth',
      steps: [],
    })
  })

  it("says what AI reads now from a task's count, or nothing", () => {
    expect(readingNow({ what: 'calls', count: 8 })).toBe('Reading 8 calls')
    expect(readingNow({ what: 'calls', count: 1 })).toBe('Reading 1 call')
    expect(readingNow({ what: 'news_items', count: 12 })).toBe('Reading 12 news items')
    for (const none of [null, undefined, { what: 'calls', count: 0 } as const]) {
      expect(readingNow(none)).toBeNull()
    }
  })
})

describe('no motion of its own (choice 16)', () => {
  const files = readdirSync(import.meta.dirname).filter(
    (name) => /\.tsx?$/.test(name) && !name.includes('.test.'),
  )

  it('reads its own files', () => {
    expect(files).toEqual(
      expect.arrayContaining(['ai-working.tsx', 'ai-made.tsx', 'words.ts', 'index.ts']),
    )
  })

  it.each(files)('%s moves nothing: only the trail fills and the words change', (name) => {
    const text = readFileSync(join(import.meta.dirname, name), 'utf8')
    expect(text).not.toMatch(/from 'motion\/react'/)
    expect(text).not.toMatch(/\banimate-|\btransition(?:-|\b)|\bduration-|\bkeyframes\b/)
    // The kit comes in only as the trail, from its own file.
    const motion = [...text.matchAll(/from '@\/components\/motion([^']*)'/g)].map((hit) => hit[1])
    expect(motion.every((path) => path === '/step-trail')).toBe(true)
  })
})
