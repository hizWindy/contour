/**
 * One opening of the voice bar (PLAN-V22 T3-1 and T3-2), with a fake mic, a fake voice tool, a fake
 * command step and an exact clock: the mic opens and listens, a pause ends the talk (2 seconds, or 4
 * when the words sound unfinished or pass 10 real words: PLAN-V33 choice 8), V keeps the words,
 * Esc throws them away, typing always works, and the answer goes to the seam. Then each state of
 * T3-2: nothing heard, the name fix, too many commands, Claude slow or down, and the mic's own
 * problems. PLAN-V23: the hint list (T1-5), hold V (choice 6) and unclear words (T1-6). PLAN-V24
 * T4-3: the model on the device, its download, and the move to it. Made-up names only: Sample
 * Logistics Pty Ltd, Vitera Pty Ltd, Jo Sample. No sound is ever kept.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiProblem } from '@/api/client'
import type { AssistantCommand, AssistantCommandIn, AssistantOnPage } from '@/api/types'
import { FakeMic, IPHONE, type FakeMicOptions } from '@/apps/companies/call-notes/mic/fake-mic'
import { TOOL_START_MS } from '@/apps/companies/call-notes/mic/session'
import { ENGINE_KEY } from '@/apps/companies/call-notes/mic/voice-engine'
import { BarSession, TIMES, type BarSnapshot } from './bar-session'
import type { AfterAnswer, Heard } from './hand-over'
import { pauseFor } from './pauses'

const TASK: AssistantCommand = {
  action: 'task',
  read_back: 'Add a task for you: send Sample Logistics the quote, due Mon 24 Nov.',
  company: null,
  person: null,
  meeting: null,
  note_text: null,
  task: null,
  email: null,
  open: null,
  change: null,
  unsure: null,
}

/** 11 real words: past 10, so it waits the long pause (PLAN-V33 choice 8). */
const SAID = 'Add a task to send Sample Logistics the quote on Monday'
/** A short command that sounds finished: the short pause. */
const SHORT = 'Add a task to send the quote on Monday'

interface SetUp {
  mic?: FakeMicOptions
  onPage?: AssistantOnPage | null
  /** The names on screen, for the name fix. */
  names?: readonly string[]
  /** The hint list, for the speech service. */
  hints?: readonly string[]
  /** The command step's answer. Default: the task above. */
  answer?: (body: AssistantCommandIn, signal: AbortSignal) => Promise<AssistantCommand>
  /** What the seam does with an answer. Default: shows its read-back. */
  after?: (heard: Heard) => AfterAnswer
}

function setUp({ mic: micOptions, onPage, names, hints, answer, after }: SetUp = {}) {
  const mic = new FakeMic(micOptions)
  const sent: AssistantCommandIn[] = []
  const handed: Heard[] = []
  const onClose = vi.fn<() => void>()
  const session = new BarSession({
    env: mic.env(),
    makeTool: mic.tool,
    onPage: onPage ?? null,
    names: names ?? [],
    hints: hints ?? [],
    read: (body, signal) => {
      sent.push(body)
      return answer ? answer(body, signal) : Promise.resolve(TASK)
    },
    hand: (heard) => {
      handed.push(heard)
      if (after) return after(heard)
      return heard.kind === 'command'
        ? { kind: 'show', line: heard.command.read_back, unsure: null, again: false }
        : { kind: 'show', line: 'Dictation', unsure: null, again: false }
    },
    onClose,
  })
  const now = (): BarSnapshot => session.getSnapshot()
  return { mic, session, sent, handed, onClose, now }
}

/** Moves the clock, and lets every promise the move freed settle. */
async function tick(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}

/** Opens the bar and waits until the mic listens. */
async function listening(options: SetUp = {}) {
  const set = setUp(options)
  set.session.start('browser_service')
  await tick(100)
  expect(set.now().phase).toBe('listening')
  return set
}

beforeEach(() => {
  vi.useFakeTimers()
})

describe('listening', () => {
  it('opens the mic, then listens: the words count from the moment the mic is allowed', async () => {
    const { session, mic, now } = setUp()
    session.start('browser_service')
    // While the mic opens, the bar says so ("Looking for a mic", "Asking to use the mic").
    expect(now().phase).toBe('starting')
    await tick(100)
    expect(now().phase).toBe('listening')
    expect(mic.tools).toHaveLength(1)
    expect(mic.tools[0]?.started).toBe(true)
    expect(mic.live()).toBe(1)
  })

  it('shows the words as they come, through the mic session', async () => {
    const { mic, now } = await listening()
    mic.hear('add a task')
    expect(now().mic?.hearing).toBe('add a task')
    mic.say('Add a task to send the quote.')
    expect(now().mic?.chunks).toEqual(['Add a task to send the quote.'])
  })
})

describe('the talk ends', () => {
  it('after 2 seconds with no new words, and the words go to the command step', async () => {
    const { mic, sent, now } = await listening()
    mic.say(SHORT)
    await tick(TIMES.pause - 1)
    expect(sent).toEqual([])
    expect(now().phase).toBe('listening')
    await tick(1)
    expect(sent).toEqual([{ text: SHORT, source: 'mic' }])
    // The mic is let go as soon as the last words are written out.
    expect(mic.live()).toBe(0)
    expect(mic.tools[0]?.stopped).toBe(true)
  })

  it.each([
    ['sound unfinished', 'Add a task for'],
    ['pass 10 real words', SAID],
  ])('after 4 seconds when the words %s (PLAN-V33 choice 8)', async (_, words) => {
    const { mic, sent, now } = await listening()
    mic.say(words)
    await tick(TIMES.longPause - 1)
    expect(sent).toEqual([])
    expect(now().phase).toBe('listening')
    await tick(1)
    expect(sent).toEqual([{ text: words, source: 'mic' }])
  })

  it('later while words are still coming', async () => {
    const { mic, sent } = await listening()
    mic.hear('add a task')
    await tick(1000)
    mic.hear('add a task to send')
    await tick(1000)
    expect(sent).toEqual([])
    await tick(TIMES.pause - 1000)
    expect(sent).toHaveLength(1)
  })

  it('not later when the same words are only written out', async () => {
    const { mic, sent } = await listening()
    mic.hear('add a task to send the quote')
    await tick(1000)
    // The service makes the words it heard final, and clears them from what it still hears, in
    // one go: no new words, so the pause goes on.
    mic.say('Add a task to send the quote.')
    mic.hear('')
    await tick(TIMES.pause - 1000)
    expect(sent).toEqual([{ text: 'Add a task to send the quote.', source: 'mic' }])
  })

  it('on V, at once, keeping the words', async () => {
    const { mic, session, sent, now } = await listening()
    mic.say(SAID)
    expect(session.pressV()).toBe(true)
    // "Working it out" while the last words come.
    expect(now().phase).toBe('working')
    await tick(0)
    expect(sent).toEqual([{ text: SAID, source: 'mic' }])
  })

  it('at 60 seconds at most, however long the words go on', async () => {
    const { mic, sent } = await listening()
    const words: string[] = []
    for (let second = 1; second < TIMES.limit / 1000; second += 1) {
      words.push(`word${String(second)}`)
      mic.hear(words.join(' '))
      await tick(1000)
    }
    expect(sent).toEqual([])
    await tick(1000)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.source).toBe('mic')
  })
})

describe('Esc', () => {
  it('throws the words away, lets the mic go at once, and closes the bar', async () => {
    const { mic, session, sent, onClose } = await listening()
    mic.say(SAID)
    session.cancel()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mic.live()).toBe(0)
    expect(mic.tools[0]?.aborted).toBe(true)
    await tick(TIMES.limit)
    expect(sent).toEqual([])
  })

  it('stops a command on its way: its answer is never handed on', async () => {
    let resolve: (command: AssistantCommand) => void = () => undefined
    const { mic, session, handed, onClose } = await listening({
      answer: () =>
        new Promise((done) => {
          resolve = done
        }),
    })
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(session.getSnapshot().phase).toBe('working')
    session.cancel()
    resolve(TASK)
    await tick(0)
    expect(handed).toEqual([])
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('typing', () => {
  it('Type instead stops the mic, and the words so far go in the text line', async () => {
    const { mic, session, now } = await listening()
    mic.say('Log a call with Jo Sample')
    session.typeInstead()
    expect(now().phase).toBe('typing')
    expect(now().draft).toBe('Log a call with Jo Sample')
    expect(mic.live()).toBe(0)
  })

  it('a typed command goes to the command step as typed', async () => {
    const { session, sent, now } = await listening()
    session.typeInstead()
    session.setDraft('  open today  ')
    session.sendTyped()
    expect(sent).toEqual([{ text: 'open today', source: 'typed' }])
    expect(now().phase).toBe('working')
    expect(now().words).toBe('open today')
  })

  it('an empty text line sends nothing', async () => {
    const { session, sent, now } = await listening()
    session.typeInstead()
    session.setDraft('   ')
    session.sendTyped()
    expect(sent).toEqual([])
    expect(now().phase).toBe('typing')
  })

  it('keeps the text line to the longest command the server takes', async () => {
    const { session, now } = await listening()
    session.typeInstead()
    session.setDraft('a'.repeat(2500))
    expect(now().draft).toHaveLength(2000)
  })

  it('with no mic, the bar opens on the text line, and it still sends', async () => {
    const { session, mic, sent, now } = setUp({ mic: { devices: [] } })
    session.start('browser_service')
    await tick(0)
    expect(now().phase).toBe('typing')
    expect(now().problem).toEqual({ kind: 'mic', problem: 'no_mic' })
    expect(mic.live()).toBe(0)
    session.setDraft('add a task to call Jo Sample on Friday')
    session.sendTyped()
    expect(sent).toEqual([{ text: 'add a task to call Jo Sample on Friday', source: 'typed' }])
  })

  it('in a browser that can run neither the speech service nor the model, the text line, and the mic is never opened', () => {
    // With no speech service, the model on the device takes over (PLAN-V24 T4-3), where it runs.
    const { session, mic, now } = setUp({ mic: { speech: false, browser: { model: false } } })
    session.start('browser_service')
    expect(now()).toMatchObject({
      phase: 'typing',
      voice: false,
      problem: { kind: 'mic', problem: 'no_speech_tool' },
    })
    expect(mic.asked).toEqual([])
  })

  it('with the setting not known, the text line, and says so: no voice goes anywhere on a guess', () => {
    const { session, mic, now } = setUp()
    session.start(null)
    expect(now()).toMatchObject({ phase: 'typing', voice: false, problem: { kind: 'no_voice' } })
    expect(mic.asked).toEqual([])
    expect(mic.model.asked).toEqual({ fetch: 0, prepare: 0 })
  })

  it('with typing chosen in Settings, the text line, with nothing to explain', () => {
    const { session, now } = setUp()
    session.start('typing')
    expect(now()).toMatchObject({ phase: 'typing', voice: false, problem: null })
  })
})

describe('what is on screen', () => {
  it('goes with the words, for a command that names no company', async () => {
    const { mic, session, sent } = await listening({ onPage: { company_key: '201' } })
    mic.say('Log a call with Jo, follow up Friday')
    session.pressV()
    await tick(0)
    expect(sent[0]?.on_page).toEqual({ company_key: '201' })
  })
})

describe('the answer', () => {
  it('goes to the seam, and the bar shows the line it gives back', async () => {
    const { mic, session, handed, now } = await listening()
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(handed).toEqual([{ kind: 'command', command: TASK, words: SAID, source: 'mic' }])
    expect(now().phase).toBe('answer')
    expect(now().answer?.line).toBe(TASK.read_back)
  })

  it('closes the bar when the seam took it somewhere (a page)', async () => {
    const { mic, session, onClose } = await listening({ after: () => ({ kind: 'close' }) })
    mic.say('Open today')
    session.pressV()
    await tick(0)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('with the AI that reads commands off, hands the words on as dictation', async () => {
    const { mic, session, handed } = await listening({
      answer: () =>
        Promise.reject(
          new ApiProblem({
            title: "The Assistant can't read commands",
            status: 409,
            code: 'assistant_off',
          }),
        ),
    })
    mic.say('Spoke to Jo Sample, they move in March')
    session.pressV()
    await tick(0)
    expect(handed).toEqual([
      { kind: 'dictation', words: 'Spoke to Jo Sample, they move in March', source: 'mic' },
    ])
  })

  it('any other failure shows the server’s words, and Try again sends the same words', async () => {
    let fail = true
    const { mic, session, sent, now } = await listening({
      answer: () =>
        fail
          ? Promise.reject(
              new ApiProblem({
                title: 'Something went wrong on our side',
                detail: 'Try again.',
                status: 500,
              }),
            )
          : Promise.resolve(TASK),
    })
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(now().phase).toBe('problem')
    expect(now().problem).toMatchObject({
      kind: 'other',
      title: 'Something went wrong on our side',
    })
    fail = false
    session.tryAgain()
    await tick(0)
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual(sent[0])
    expect(now().phase).toBe('answer')
  })
})

describe('V while the bar shows a line or a problem', () => {
  it('listens again, from the start', async () => {
    const { mic, session, now } = await listening()
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(now().phase).toBe('answer')
    expect(session.pressV()).toBe(true)
    await tick(100)
    expect(now().phase).toBe('listening')
    expect(mic.tools).toHaveLength(2)
  })

  it('does nothing while the words are worked out, or in the text line', async () => {
    const { mic, session } = await listening({ answer: () => new Promise(() => undefined) })
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(session.getSnapshot().phase).toBe('working')
    expect(session.pressV()).toBe(false)
    session.typeInstead()
    expect(session.pressV()).toBe(false)
  })
})

/** The command step said no, as the server says it. */
function refused(status: number, code: string): Promise<never> {
  return Promise.reject(new ApiProblem({ title: "That didn't work", status, code }))
}

describe('each state (T3-2)', () => {
  it('nothing heard: no word 6 seconds after the mic opened, and the mic is let go', async () => {
    const { mic, session, sent, now } = setUp()
    session.start('browser_service')
    // The mic opens at once here, so the 6 seconds count from now.
    await tick(0)
    expect(now().phase).toBe('listening')
    await tick(TIMES.firstWords - 1)
    expect(now().phase).toBe('listening')
    await tick(1)
    expect(now()).toMatchObject({ phase: 'problem', problem: { kind: 'nothing_heard' } })
    expect(mic.live()).toBe(0)
    expect(sent).toEqual([])
  })

  it('nothing heard: V before any word says so at once, and V again listens again', async () => {
    const { mic, session, now } = await listening()
    session.pressV()
    expect(now().problem).toEqual({ kind: 'nothing_heard' })
    session.pressV()
    await tick(100)
    expect(now().phase).toBe('listening')
    expect(mic.tools).toHaveLength(2)
  })

  it('nothing heard: Try again listens again, and Type instead opens the text line', async () => {
    const { session, now } = await listening()
    session.pressV()
    session.tryAgain()
    await tick(100)
    expect(now().phase).toBe('listening')
    session.pressV()
    session.typeInstead()
    expect(now()).toMatchObject({ phase: 'typing', draft: '' })
  })

  it('the name fix: a name heard nearly right is put right, and the bar keeps saying so', async () => {
    const { mic, session, sent, now } = await listening({
      names: ['Vitera Pty Ltd', 'Jo Sample'],
    })
    mic.say('Log a call with Jo at Vitara')
    expect(now().mic?.chunks).toEqual(['Log a call with Jo at Vitera'])
    session.pressV()
    await tick(0)
    expect(sent[0]?.text).toBe('Log a call with Jo at Vitera')
    expect(now().fixes).toEqual([{ from: 'Vitara', to: 'Vitera' }])
  })

  it('too many commands: the words stay, and nothing more is sent', async () => {
    const { mic, session, sent, now } = await listening({
      answer: () => refused(429, 'too_many_commands'),
    })
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(now()).toMatchObject({ phase: 'problem', problem: { kind: 'too_many' }, words: SAID })
    expect(sent).toHaveLength(1)
  })

  it('Claude slow or down: the words stay, and Try again sends the same words again', async () => {
    let down = true
    const { mic, session, sent, now } = await listening({
      answer: () => (down ? refused(503, 'claude_unavailable') : Promise.resolve(TASK)),
    })
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(now()).toMatchObject({ phase: 'problem', problem: { kind: 'too_slow' }, words: SAID })
    down = false
    session.tryAgain()
    await tick(0)
    expect(sent.map((body) => body.text)).toEqual([SAID, SAID])
    expect(now().phase).toBe('answer')
  })

  it('an answer that doesn’t come in time is Claude slow too, and Type instead keeps the words', async () => {
    const { mic, session, now } = await listening({ answer: () => refused(0, 'timeout') })
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(now().problem).toEqual({ kind: 'too_slow' })
    session.typeInstead()
    expect(now()).toMatchObject({ phase: 'typing', draft: SAID })
  })

  it('words the server finds empty read as nothing heard', async () => {
    const { mic, session, now } = await listening({
      answer: () => refused(422, 'command_empty'),
    })
    mic.say('...')
    session.pressV()
    await tick(0)
    expect(now().problem).toEqual({ kind: 'nothing_heard' })
  })

  it('the mic stops mid-talk: the words so far stay, and Carry on puts them in the text line', async () => {
    const { mic, session, sent, now } = await listening()
    mic.say('Spoke to Jo Sample about the lease')
    mic.unplug()
    expect(now()).toMatchObject({
      phase: 'problem',
      words: 'Spoke to Jo Sample about the lease',
      problem: { kind: 'mic', problem: 'cut_off' },
    })
    expect(mic.live()).toBe(0)
    session.typeInstead()
    expect(now()).toMatchObject({ phase: 'typing', draft: 'Spoke to Jo Sample about the lease' })
    expect(sent).toEqual([])
  })

  it('the mic goes before its own check heard a voice: still "the mic stopped", with the words', async () => {
    const { mic, session, now } = setUp({ mic: { level: 0 } })
    session.start('browser_service')
    await tick(0)
    expect(now().phase).toBe('listening')
    mic.say('Spoke to Jo Sample')
    mic.unplug()
    expect(now()).toMatchObject({
      phase: 'problem',
      words: 'Spoke to Jo Sample',
      problem: { kind: 'mic', problem: 'cut_off' },
    })
  })

  it('writing the last words out takes too long: the words so far stay, with the mic’s words', async () => {
    const { mic, session, now } = await listening({ mic: { toolNeverFinishes: true } })
    mic.say('The lease ends in June')
    session.pressV()
    expect(now().phase).toBe('working')
    await tick(5000)
    expect(now()).toMatchObject({
      phase: 'problem',
      words: 'The lease ends in June',
      problem: { kind: 'mic', problem: 'too_slow' },
    })
  })

  it('the voice tool fails before any word: the text line, and Try again listens again', async () => {
    // Where the model can't run: elsewhere a refusal before any word moves to the model.
    const { mic, session, now } = await listening({ mic: { browser: { model: false } } })
    mic.fail('tool_failed')
    expect(now()).toMatchObject({
      phase: 'typing',
      problem: { kind: 'mic', problem: 'tool_failed' },
    })
    session.tryAgain()
    await tick(100)
    expect(now().phase).toBe('listening')
  })

  it('the browser blocks the mic: the text line, with the words to fix it', async () => {
    const { session, now } = setUp({ mic: { refuse: { name: 'NotAllowedError' } } })
    session.start('browser_service')
    await tick(0)
    expect(now()).toMatchObject({
      phase: 'typing',
      problem: { kind: 'mic', problem: 'blocked_browser' },
    })
  })

  it('never keeps the sound: nothing records, and only the words go to the server', async () => {
    const recorder = vi.fn()
    vi.stubGlobal('MediaRecorder', recorder)
    const { mic, session, sent } = await listening({ onPage: { company_key: '201' } })
    mic.say(SAID)
    session.pressV()
    await tick(0)
    expect(recorder).not.toHaveBeenCalled()
    expect(sent).toEqual([{ text: SAID, source: 'mic', on_page: { company_key: '201' } }])
    expect(mic.live()).toBe(0)
  })
})

describe('a mic another app holds (PLAN-V24 T1-4)', () => {
  const BUSY: FakeMicOptions = { refuse: { name: 'NotReadableError' } }

  it('shows the problem with Try again and Type instead, before the text line', async () => {
    const { mic, session, now } = setUp({ mic: BUSY })
    session.start('browser_service')
    await tick(0)
    expect(now()).toMatchObject({
      phase: 'problem',
      words: '',
      voice: true,
      problem: { kind: 'mic', problem: 'busy' },
    })
    expect(mic.live()).toBe(0)
    // Muted in the other app: Try again listens.
    mic.refuse = null
    session.tryAgain()
    await tick(100)
    expect(now().phase).toBe('listening')
  })

  it('Type instead opens the text line, and a typed command goes', async () => {
    const { session, sent, now } = setUp({ mic: BUSY })
    session.start('browser_service')
    await tick(0)
    session.typeInstead()
    expect(now()).toMatchObject({ phase: 'typing', draft: '', problem: null })
    session.setDraft('open today')
    session.sendTyped()
    expect(sent).toEqual([{ text: 'open today', source: 'typed' }])
  })

  it('V listens again, as with any problem', async () => {
    const { mic, session, now } = setUp({ mic: BUSY })
    session.start('browser_service')
    await tick(0)
    mic.refuse = null
    expect(session.pressV()).toBe(true)
    await tick(100)
    expect(now().phase).toBe('listening')
  })
})

describe('the hint list (PLAN-V23 T1-5)', () => {
  it('fixes a name heard nearly right, and goes to the voice tool as it starts', async () => {
    const { mic, now } = await listening({
      names: ['Vitera Pty Ltd', 'Jo Sample'],
      hints: ['Vitera', 'Jo Sample', 'fitout'],
    })
    expect(mic.tools[0]?.hints).toEqual(['Vitera', 'Jo Sample', 'fitout'])
    mic.say('Log a call with Jo at Vitara')
    expect(now().mic?.chunks).toEqual(['Log a call with Jo at Vitera'])
    expect(now().mic?.fixes).toEqual([{ from: 'Vitara', to: 'Vitera' }])
  })

  it('a list that comes in after the bar opened fixes the words from then on', async () => {
    const { mic, session, now } = await listening()
    mic.say('Spoke to Vitara')
    session.setNames(['Vitera Pty Ltd'], ['Vitera'])
    mic.say('Vitara wants a test fit')
    expect(now().mic?.chunks).toEqual(['Spoke to Vitara', 'Vitera wants a test fit'])
    // The service hears the hints from its next start: Try again, after a problem.
    session.typeInstead()
    session.tryAgain()
    await tick(100)
    expect(mic.tools.at(-1)?.hints).toEqual(['Vitera'])
  })
})

describe('hold V (PLAN-V23 choice 6)', () => {
  it('held 0.4 seconds: no pause ends the talk, and letting go does', async () => {
    const { mic, session, sent, now } = await listening()
    session.vDown()
    await tick(TIMES.hold)
    mic.say(SAID)
    await tick(TIMES.longPause * 3)
    expect(now().phase).toBe('listening')
    expect(sent).toEqual([])
    session.vUp()
    await tick(0)
    expect(sent).toEqual([{ text: SAID, source: 'mic' }])
    expect(mic.live()).toBe(0)
  })

  it('a tap works as before: let go at once, and the pause still ends the talk', async () => {
    const { mic, session, sent, now } = await listening()
    session.vDown()
    await tick(TIMES.hold - 100)
    session.vUp()
    expect(now().phase).toBe('listening')
    mic.say(SAID)
    await tick(pauseFor(SAID, TIMES))
    expect(sent).toEqual([{ text: SAID, source: 'mic' }])
  })

  it('held while the mic opens: the wait for the first word doesn’t end it either', async () => {
    const { mic, session, now } = setUp()
    session.start('browser_service')
    session.vDown()
    await tick(TIMES.firstWords * 2)
    expect(now().phase).toBe('listening')
    mic.say(SAID)
    session.vUp()
    await tick(0)
    expect(now().phase).toBe('answer')
  })

  it('letting go of a V that wasn’t held, or after the talk is over, does nothing', async () => {
    const { mic, session, sent, now } = await listening()
    session.vUp()
    expect(now().phase).toBe('listening')
    session.vDown()
    await tick(TIMES.hold)
    mic.say(SAID)
    // Done first, by the button: the words go once.
    session.done()
    session.vUp()
    await tick(0)
    expect(sent).toEqual([{ text: SAID, source: 'mic' }])
  })

  it('V down where nothing listens (the text line) is no hold', async () => {
    const { session, now } = await listening()
    session.typeInstead()
    session.vDown()
    await tick(TIMES.hold)
    session.vUp()
    expect(now().phase).toBe('typing')
  })
})

describe('unclear words (PLAN-V23 T1-6)', () => {
  const LINE =
    "We didn't catch that clearly. You said: 'um the north'. Say it again, or fix the words."

  it('wait in the text line with the stop line, and Enter sends them as typed', async () => {
    const { mic, session, sent, now } = await listening({
      after: () => ({ kind: 'unclear', words: 'um the north', line: LINE }),
    })
    mic.say('um the north')
    session.pressV()
    await tick(0)
    expect(now()).toMatchObject({
      phase: 'typing',
      draft: 'um the north',
      problem: { kind: 'unclear', line: LINE },
    })
    expect(mic.live()).toBe(0)
    session.setDraft('open Northwind')
    session.sendTyped()
    expect(sent.at(-1)).toEqual({ text: 'open Northwind', source: 'typed' })
    expect(now().problem).toBeNull()
  })

  it('Say it again listens again', async () => {
    const { mic, session, now } = await listening({
      after: () => ({ kind: 'unclear', words: 'um', line: LINE }),
    })
    mic.say('um')
    session.pressV()
    await tick(0)
    expect(now().phase).toBe('typing')
    session.tryAgain()
    await tick(100)
    expect(now()).toMatchObject({ phase: 'listening', problem: null })
    expect(mic.tools).toHaveLength(2)
  })
})

describe('every device (PLAN-V24 T4-3)', () => {
  const BYTES = 83_000_000

  it('on an iPhone, listens with the model on the device, not the browser’s service', async () => {
    const { mic, sent } = await listening({ mic: { browser: IPHONE } })
    expect(mic.model.asked.prepare).toBe(1)
    expect(mic.tools.map((tool) => tool.nameCase)).toEqual(['any'])
    mic.say(SAID)
    await tick(pauseFor(SAID, TIMES))
    expect(sent).toEqual([{ text: SAID, source: 'mic' }])
  })

  it('stays starting while the model downloads, and no wait counts until the mic listens', async () => {
    const { session, mic, now } = setUp({ mic: { browser: IPHONE, modelBytes: BYTES } })
    session.start('browser_service')
    await tick(100)
    expect(now()).toMatchObject({
      phase: 'starting',
      mic: { preparing: { loaded: 0, total: BYTES, device: 'phone' } },
    })
    // A slow download: far longer than the 6 seconds with no first word.
    await tick(TIMES.firstWords * 3)
    mic.model.progress(41_000_000)
    expect(now()).toMatchObject({ phase: 'starting', problem: null })
    expect(now().mic?.preparing?.loaded).toBe(41_000_000)
    expect(mic.asked).toEqual([])
    mic.model.done()
    await tick(100)
    expect(now()).toMatchObject({ phase: 'listening', mic: { preparing: null } })
    expect(mic.live()).toBe(1)
  })

  it('Type instead skips the download: the text line, and the mic never opens', async () => {
    const { session, mic, now } = setUp({ mic: { browser: IPHONE, modelBytes: BYTES } })
    session.start('browser_service')
    await tick(100)
    session.typeInstead()
    expect(now()).toMatchObject({ phase: 'typing', mic: null })
    mic.model.done()
    await tick(100)
    expect(mic.asked).toEqual([])
    expect(mic.tools).toHaveLength(0)
  })

  it('V while the model downloads closes the bar: nothing was heard', async () => {
    const { session, mic, onClose } = setUp({ mic: { browser: IPHONE, modelBytes: BYTES } })
    session.start('browser_service')
    await tick(100)
    expect(session.pressV()).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mic.asked).toEqual([])
  })

  it('a download that failed shows its problem, with Try again first, then Type instead', async () => {
    const { session, mic, now } = setUp({ mic: { browser: IPHONE, modelBytes: BYTES } })
    session.start('browser_service')
    await tick(100)
    mic.model.fail('download')
    await tick(0)
    expect(now()).toMatchObject({
      phase: 'problem',
      voice: true,
      problem: { kind: 'mic', problem: 'download_failed' },
    })
    session.tryAgain()
    await tick(100)
    expect(mic.model.asked.prepare).toBe(2)
    mic.model.done()
    await tick(100)
    expect(now().phase).toBe('listening')
  })

  it('a service that doesn’t start in 5 seconds moves to the model, and the bar starts again', async () => {
    const { session, mic, now, sent } = setUp({
      mic: { toolNeverReady: true, modelBytes: BYTES },
    })
    session.start('browser_service')
    await tick(100)
    // The mic is allowed, so the bar listens, but the service never says it does.
    expect(now().phase).toBe('listening')
    await tick(TOOL_START_MS)
    expect(mic.storage.get(ENGINE_KEY)).toBe('model')
    expect(now()).toMatchObject({
      phase: 'starting',
      problem: null,
      mic: { preparing: { total: BYTES, device: 'computer' } },
    })
    // No first-word wait ran out while it downloads.
    await tick(TIMES.firstWords * 2)
    expect(now().phase).toBe('starting')
    mic.toolNeverReady = false
    mic.model.done()
    await tick(100)
    expect(now().phase).toBe('listening')
    expect(mic.tools.at(-1)?.nameCase).toBe('any')
    mic.say(SAID)
    await tick(pauseFor(SAID, TIMES))
    expect(sent).toEqual([{ text: SAID, source: 'mic' }])
  })

  it('with browser_model, a Chrome laptop listens with the model too', async () => {
    const { session, mic, now } = setUp()
    session.start('browser_model')
    await tick(100)
    expect(now().phase).toBe('listening')
    expect(mic.tools.map((tool) => tool.nameCase)).toEqual(['any'])
  })
})
