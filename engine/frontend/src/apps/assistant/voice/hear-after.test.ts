/**
 * A card that closed as it was sent (PLAN-V41 T1-2, `hearAfter`): the conversation still gives it
 * the rep's words while its send can be stopped, like "cancel" in a booking's 5 seconds. Both
 * voices: the browser's own service, and live voice. Made-up names only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TIMES, type CardTook } from './bar-session'
import { ear, live, setUp, tick, type SetUp } from './live/fake-session'
import { ok } from './live/bridge'
import { pauseFor } from './pauses'

const STOPPED: CardTook = { line: 'Nothing was booked.', reply: ok('Nothing was booked.') }

/** The bar listens with the browser's own service, and a turn is said whole. */
async function listening(options: SetUp = {}) {
  const set = setUp({ liveOn: false, conversation: true, ...options })
  set.session.start('browser_service')
  await tick(100)
  const say = async (words: string): Promise<void> => {
    set.mic.say(words)
    await tick(pauseFor(words, TIMES))
  }
  return { ...set, say }
}

/** What a card that was just sent hears. It reads "Cancel" only. */
function afterSend() {
  const heard: string[] = []
  return {
    heard,
    take: (words: string): CardTook | null => {
      heard.push(words)
      return words === 'Cancel' ? STOPPED : null
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

describe('hearAfter', () => {
  it('a turn goes to the card that was just sent, with no AI', async () => {
    const { session, say, readings, now } = await listening()
    const card = afterSend()
    session.hearAfter(card.take)
    await say('Cancel')
    expect(card.heard).toEqual(['Cancel'])
    expect(readings).toEqual([])
    expect(now().conversation?.line).toBe('Nothing was booked.')
  })

  it('words it doesn’t read are a new command', async () => {
    const { session, say, readings } = await listening()
    const card = afterSend()
    session.hearAfter(card.take)
    await say('Open Northwind')
    expect(readings.map((one) => one.body.text)).toEqual(['Open Northwind'])
    // With no card's boxes: nothing of the card that closed goes with it.
    expect(readings[0]?.body).not.toHaveProperty('card')
  })

  it('a card that opened meanwhile hears instead of it', async () => {
    const set = await listening()
    const card = afterSend()
    set.session.hearAfter(card.take)
    const next = ear(set, () => ({ line: 'The open card took it.' }))
    await set.say('Cancel')
    expect(next.took).toEqual(['Cancel'])
    expect(card.heard).toEqual([])
  })

  it('hears nothing once it is let go: "Cancel" alone is dropped quietly, as with no card', async () => {
    const { session, say, readings } = await listening()
    const card = afterSend()
    const letGo = session.hearAfter(card.take)
    letGo()
    await say('Cancel')
    expect(card.heard).toEqual([])
    expect(readings).toEqual([])
  })

  it('the newest one hears, and the first one’s end doesn’t take it away', async () => {
    const { session, say } = await listening()
    const first = afterSend()
    const second = afterSend()
    const letGoFirst = session.hearAfter(first.take)
    session.hearAfter(second.take)
    letGoFirst()
    await say('Cancel')
    expect(first.heard).toEqual([])
    expect(second.heard).toEqual(['Cancel'])
  })

  it('live voice: the rep’s own words go to it, and it answers the call', async () => {
    const { session, talk, readings } = await live()
    const card = afterSend()
    session.hearAfter(card.take)
    // Gemini's request says it its own way: the card reads what the rep said.
    talk.call('call-1', 'Stop the booking', 'Cancel')
    await tick()
    expect(card.heard).toEqual(['Cancel'])
    expect(readings).toEqual([])
    expect(talk.answerTo('call-1')?.message).toBe('Nothing was booked.')
  })
})
