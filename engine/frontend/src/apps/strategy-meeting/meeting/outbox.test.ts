/**
 * The meeting screen's outbox (PLAN-V38 choice 25, "Nothing said is lost"), with no page: what is
 * kept in the browser, the order things are sent in, a dropped network, a refusal, and End's wait.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  forgetOtherMeetings,
  noteKey,
  Outbox,
  outboxKey,
  OutboxSender,
  RETRY_MS,
  type OutEntry,
  type OutNote,
  type Outcome,
  type OutStep,
} from './outbox'

const KEY = outboxKey('person-1', 'meeting-1')

function note(key: string, body = 'Jo sends the layout by Friday'): OutNote {
  return { kind: 'note', key, body, projectId: 'project-1', at: 1, refused: null }
}

function step(key: string, atStep: number, mark: OutStep['mark'] = null): OutStep {
  return { kind: 'step', key, atStep, projectId: mark ? 'project-1' : null, mark, at: 1 }
}

/** A send the test answers by hand, one call at a time. */
function handSend() {
  const calls: { entry: OutEntry; answer: (outcome: Outcome) => void }[] = []
  const send = (entry: OutEntry): Promise<Outcome> =>
    new Promise((resolve) => {
      calls.push({ entry, answer: resolve })
    })
  return { calls, send }
}

/** Lets the promise callbacks run. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) await Promise.resolve()
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('what the outbox keeps', () => {
  it('writes each entry to the browser before it is sent, so a reload finds it', () => {
    const outbox = new Outbox(KEY, window.localStorage)
    outbox.add(note('n-1'))
    outbox.dismiss('note-9')
    const again = new Outbox(KEY, window.localStorage)
    expect(again.getSnapshot().entries).toEqual([note('n-1')])
    expect(again.getSnapshot().dismissed).toEqual(['note-9'])
    // Sending and offline are this page's own, never kept.
    expect(again.getSnapshot().sending).toEqual([])
    expect(again.getSnapshot().offline).toBe(false)
  })

  it('clears its place once nothing is left', () => {
    const outbox = new Outbox(KEY, window.localStorage)
    outbox.add(note('n-1'))
    outbox.remove('n-1')
    expect(window.localStorage.getItem(KEY)).toBeNull()
  })

  it('reads past anything broken in the browser’s storage', () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        entries: [note('n-1'), { kind: 'note' }, 'junk', null],
        dismissed: [3, 'a'],
      }),
    )
    const outbox = new Outbox(KEY, window.localStorage)
    expect(outbox.getSnapshot().entries).toEqual([note('n-1')])
    expect(outbox.getSnapshot().dismissed).toEqual(['a'])
    window.localStorage.setItem(KEY, '{not json')
    expect(new Outbox(KEY, window.localStorage).getSnapshot().entries).toEqual([])
  })

  it('keeps working in the page when the browser refuses storage', () => {
    const refusing = {
      getItem: () => {
        throw new Error('refused')
      },
      setItem: () => {
        throw new Error('refused')
      },
      removeItem: () => {
        throw new Error('refused')
      },
    } as unknown as Storage
    const outbox = new Outbox(KEY, refusing)
    outbox.add(note('n-1'))
    expect(outbox.getSnapshot().entries).toHaveLength(1)
    expect(new Outbox(KEY, null).getSnapshot().entries).toEqual([])
  })

  it('keeps only the newest plain move, and every move that marks a project', () => {
    const outbox = new Outbox(KEY, window.localStorage)
    outbox.move(step('s-1', 1))
    outbox.move(step('s-2', 2, 'discussed'))
    outbox.move(step('s-3', 3))
    outbox.move(step('s-4', 2))
    expect(outbox.getSnapshot().entries.map((entry) => entry.key)).toEqual(['s-2', 's-4'])
    // A plain move on its way stays: it is already sent.
    outbox.setSending('s-4', true)
    outbox.move(step('s-5', 1))
    expect(outbox.getSnapshot().entries.map((entry) => entry.key)).toEqual(['s-2', 's-4', 's-5'])
  })

  it('gives each note its own key, as the server takes it', () => {
    const one = noteKey()
    expect(one).toMatch(/^[A-Za-z0-9_.:-]{1,64}$/)
    expect(noteKey()).not.toBe(one)
  })

  it('forgets the person’s other meetings, and leaves everyone else’s', () => {
    window.localStorage.setItem(outboxKey('person-1', 'meeting-0'), '{}')
    window.localStorage.setItem(outboxKey('person-2', 'meeting-0'), '{}')
    window.localStorage.setItem(KEY, '{}')
    window.localStorage.setItem('lead-finder-theme', 'dark')
    forgetOtherMeetings(window.localStorage, 'person-1', 'meeting-1')
    expect(window.localStorage.getItem(outboxKey('person-1', 'meeting-0'))).toBeNull()
    expect(window.localStorage.getItem(outboxKey('person-2', 'meeting-0'))).toBe('{}')
    expect(window.localStorage.getItem(KEY)).toBe('{}')
    expect(window.localStorage.getItem('lead-finder-theme')).toBe('dark')
  })
})

describe('sending', () => {
  it('sends each kind in order, one at a time, and a note never holds up a move', async () => {
    const outbox = new Outbox(KEY, window.localStorage)
    const { calls, send } = handSend()
    const sender = new OutboxSender(outbox, send)
    outbox.subscribe(sender.pump)
    outbox.add(note('n-1'))
    outbox.add(note('n-2'))
    outbox.move(step('s-1', 2, 'discussed'))
    sender.pump()
    // The first note and the move go at once; the second note waits for the first.
    expect(calls.map((call) => call.entry.key)).toEqual(['n-1', 's-1'])
    calls[1]?.answer({ kind: 'sent' })
    await settle()
    expect(outbox.getSnapshot().entries.map((entry) => entry.key)).toEqual(['n-1', 'n-2'])
    calls[0]?.answer({ kind: 'sent' })
    await settle()
    expect(calls.map((call) => call.entry.key)).toEqual(['n-1', 's-1', 'n-2'])
    calls[2]?.answer({ kind: 'sent' })
    await settle()
    expect(outbox.getSnapshot().entries).toEqual([])
    sender.stop()
  })

  it('sends an entry once: settling it never sends it again', async () => {
    const outbox = new Outbox(KEY, window.localStorage)
    const { calls, send } = handSend()
    const sender = new OutboxSender(outbox, send)
    outbox.subscribe(sender.pump)
    outbox.add(note('n-1'))
    sender.pump()
    calls[0]?.answer({ kind: 'sent' })
    await settle()
    expect(calls).toHaveLength(1)
    sender.stop()
  })

  it('waits while the network is down, then sends again with the same key', async () => {
    vi.useFakeTimers()
    let now = 0
    const outbox = new Outbox(KEY, window.localStorage)
    const { calls, send } = handSend()
    const sender = new OutboxSender(outbox, send, () => now)
    outbox.subscribe(sender.pump)
    outbox.add(note('n-1'))
    sender.pump()
    calls[0]?.answer({ kind: 'later', offline: true, soon: false })
    await settle()
    expect(outbox.getSnapshot().offline).toBe(true)
    expect(calls).toHaveLength(1)

    // Back online: it goes at once, with the same key.
    sender.online()
    expect(calls.map((call) => call.entry.key)).toEqual(['n-1', 'n-1'])
    calls[1]?.answer({ kind: 'later', offline: true, soon: false })
    await settle()

    // Or after its wait, by itself.
    now += RETRY_MS
    vi.advanceTimersByTime(RETRY_MS)
    expect(calls).toHaveLength(3)
    calls[2]?.answer({ kind: 'sent' })
    await settle()
    expect(outbox.getSnapshot().offline).toBe(false)
    expect(outbox.getSnapshot().entries).toEqual([])
    sender.stop()
  })

  it('keeps a refused note with why, and drops a refused move', async () => {
    const outbox = new Outbox(KEY, window.localStorage)
    const { calls, send } = handSend()
    const sender = new OutboxSender(outbox, send)
    outbox.subscribe(sender.pump)
    outbox.add(note('n-1', '   '))
    outbox.move(step('s-1', 3, 'discussed'))
    sender.pump()
    const why = { title: 'The meeting has ended', detail: null }
    calls[0]?.answer({ kind: 'refused', why })
    calls[1]?.answer({ kind: 'refused', why })
    await settle()
    expect(outbox.getSnapshot().entries).toEqual([{ ...note('n-1', '   '), refused: why }])
    // A refused note isn't sent again, and End doesn't wait for it.
    expect(calls).toHaveLength(2)
    expect(outbox.waiting()).toBe(0)
    sender.stop()
  })

  it('stops for good: an answer that comes after changes nothing', async () => {
    const outbox = new Outbox(KEY, window.localStorage)
    const { calls, send } = handSend()
    const sender = new OutboxSender(outbox, send)
    outbox.subscribe(sender.pump)
    outbox.add(note('n-1'))
    sender.pump()
    sender.stop()
    calls[0]?.answer({ kind: 'sent' })
    await settle()
    // Still here, for the next screen to send.
    expect(outbox.getSnapshot().entries).toHaveLength(1)
    expect(outbox.getSnapshot().sending).toEqual([])
  })
})

describe('waiting for everything to go (End meeting)', () => {
  it('resolves at once with nothing to send, and once the last entry goes', async () => {
    const outbox = new Outbox(KEY, window.localStorage)
    await expect(outbox.whenSent()).resolves.toBeUndefined()
    outbox.add(note('n-1'))
    let done = false
    const waiting = outbox.whenSent().then(() => {
      done = true
    })
    await settle()
    expect(done).toBe(false)
    outbox.remove('n-1')
    await waiting
    expect(done).toBe(true)
  })

  it('stops waiting when asked', async () => {
    const outbox = new Outbox(KEY, window.localStorage)
    outbox.add(note('n-1'))
    const stop = new AbortController()
    const waiting = outbox.whenSent(stop.signal)
    stop.abort()
    await expect(waiting).rejects.toThrow('Stopped')
  })
})
