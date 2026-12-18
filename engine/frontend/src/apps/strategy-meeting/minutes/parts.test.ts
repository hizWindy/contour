/**
 * What goes out, as parts (PLAN-V38 choice 27): which can be ticked, the main button's four
 * wordings, the "Ready to send" tile at each point of a send, and a minutes email read back into
 * its parts for the preview. And a few of the page's words: one and many, and a meeting shorter
 * than a minute.
 */
import { describe, expect, it } from 'vitest'
import { emailBlocks } from './email-text'
import {
  CHANGE_ONE,
  EMAIL_JO,
  EMAIL_KEYS,
  HUBSPOT_KEYS,
  minutesOf,
  previewOf,
  TASK_ONE,
  withStates,
} from './fixtures'
import { allSent, canTick, partsOf, readyTile, sendWords, tickedParts } from './parts'
import { GROUP_THINGS, lengthWords, showWords } from './words'

const minutes = minutesOf()
const parts = partsOf(minutes.outgoing)
const only = (keys: readonly string[]) => parts.filter((part) => keys.includes(part.key))

describe('the parts', () => {
  it('lists every part in the groups’ order', () => {
    expect(parts.map((part) => part.key)).toEqual([...HUBSPOT_KEYS, ...EMAIL_KEYS])
    expect(parts.find((part) => part.key === CHANGE_ONE)?.needsHubSpot).toBe(true)
    expect(parts.find((part) => part.key === EMAIL_JO)?.needsHubSpot).toBe(false)
  })

  it("ticks what can go: not sent, no problem, and HubSpot there when it's needed", () => {
    const task = parts[0]
    if (!task) throw new Error('no task')
    expect(canTick(task, false)).toBe(true)
    expect(canTick(task, true)).toBe(false)
    expect(canTick({ ...task, state: 'sent' }, false)).toBe(false)
    expect(canTick({ ...task, state: 'failed' }, false)).toBe(true)
    expect(canTick({ ...task, problem: 'No HubSpot user.' }, false)).toBe(false)
    const email = parts.find((part) => part.key === EMAIL_JO)
    if (!email) throw new Error('no email')
    expect(canTick(email, true)).toBe(true)
    expect(tickedParts(parts, new Set([TASK_ONE]), false)).toHaveLength(parts.length - 1)
  })

  it('words the main button by what is ticked', () => {
    expect(sendWords(parts)).toBe('Send to HubSpot and the team')
    expect(sendWords(only(HUBSPOT_KEYS))).toBe('Send to HubSpot')
    expect(sendWords(only(EMAIL_KEYS))).toBe('Send to the team')
    expect(sendWords([])).toBe('Nothing to send')
  })
})

describe('the Ready to send tile', () => {
  const sent = (keys: readonly string[]) =>
    withStates(minutes, Object.fromEntries(keys.map((key) => [key, { state: 'sent' as const }])))

  it('counts what is still to go, before anything went', () => {
    expect(readyTile(minutes, parts)).toEqual({
      figure: '2\u00a0tasks and 1\u00a0change',
      line: '2 deal notes and 3 emails. Not sent yet.',
    })
  })

  it('says HubSpot updated, or the summary sent, when one side went', () => {
    const hubspot = sent(HUBSPOT_KEYS)
    expect(readyTile(hubspot, partsOf(hubspot.outgoing))).toEqual({
      figure: 'HubSpot updated',
      line: "The summary isn't sent yet.",
    })
    const team = sent(EMAIL_KEYS)
    expect(readyTile(team, partsOf(team.outgoing))).toEqual({
      figure: 'Summary sent',
      line: 'Still to send to HubSpot: 2 tasks, 1 change and 2 notes.',
    })
  })

  it('says all sent, with when, and counts what didn’t go', () => {
    const all = {
      ...sent([...HUBSPOT_KEYS, ...EMAIL_KEYS]),
      sent_words: 'Sent to 3 people at 10:02 am',
    }
    const allParts = partsOf(all.outgoing)
    expect(allSent(allParts)).toBe(true)
    expect(readyTile(all, allParts)).toEqual({
      figure: 'All sent',
      line: 'Sent to 3 people at 10:02 am.',
    })
    const failed = withStates(sent(EMAIL_KEYS), { [TASK_ONE]: { state: 'failed', error: 'No.' } })
    expect(readyTile(failed, partsOf(failed.outgoing))).toEqual({
      figure: '5 to send',
      line: "1 didn't go. Try again sends only those.",
    })
  })
})

describe('the email, read back for its preview', () => {
  it('finds the title, the paragraphs, the headings, the lists and the button', () => {
    expect(emailBlocks(previewOf().text)).toEqual([
      { kind: 'title', text: 'Strategy meeting, Tue 15 Dec' },
      { kind: 'paragraph', text: 'Hi Jo,' },
      {
        kind: 'paragraph',
        text: "Here's what you agreed to do at the strategy meeting on Tue 15 Dec.",
      },
      { kind: 'bullets', items: ['Send the test fit · Northwind fit-out · by Fri 18 Dec'] },
      { kind: 'heading', text: 'Summary of the meeting' },
      {
        kind: 'bullets',
        items: [
          'Northwind fit-out moves to the proposal stage.',
          'Harbourline wants a second layout option before Christmas.',
        ],
      },
      { kind: 'link', label: 'See every action in Contour HQ' },
    ])
  })
})

describe('the page’s words', () => {
  it('says how long the meeting ran, and "Under a minute" for one shorter than that', () => {
    expect(lengthWords(52, 3)).toBe('52 minutes · 3 came')
    expect(lengthWords(1, 3)).toBe('1 minute · 3 came')
    // The server counts whole minutes, rounded down: 37 seconds is 0.
    expect(lengthWords(0, 3)).toBe('Under a minute · 3 came')
  })

  it('names a group’s Show and Hide for one part and for many', () => {
    expect(showWords(false, 1, GROUP_THINGS.changes)).toBe('Show the 1 change')
    expect(showWords(true, 1, GROUP_THINGS.tasks)).toBe('Hide the 1 task')
    expect(showWords(false, 2, GROUP_THINGS.tasks)).toBe('Show the 2 tasks')
    expect(showWords(true, 3, GROUP_THINGS.emails)).toBe('Hide the 3 emails')
  })
})
