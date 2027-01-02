/**
 * A client meeting's facts in words (PLAN-V41 T2-2 and T2-3): where it is, who is on it, whose it
 * is, and how far its pre-read and its follow-up are.
 */
import { describe, expect, it } from 'vitest'
import {
  connectLine,
  FOLLOW_UP_WORDS,
  peopleWords,
  preReadWords,
  reconnectLine,
  STEP_WORDS,
  stepNote,
  whereWords,
  whoseWords,
} from './view-words'

const draft = (status: 'drafting' | 'draft' | 'sent' | 'failed') => ({
  id: 'f0f0f0f0-0000-0000-0000-000000000001',
  status,
  sent_at: null,
})

describe('where a meeting is', () => {
  it.each([
    [{ where: 'online', platform: 'teams', place: null }, 'Teams'],
    [{ where: 'online', platform: 'zoom', place: null }, 'Zoom'],
    [{ where: 'online', platform: 'meet', place: null }, 'Google Meet'],
    [{ where: 'online', platform: null, place: null }, 'Online'],
    [{ where: 'in_person', platform: null, place: '12 Sample Street' }, '12 Sample Street'],
    [{ where: 'in_person', platform: null, place: '  ' }, 'In person'],
    [{ where: 'unknown', platform: null, place: 'Level 2' }, 'Level 2'],
    [{ where: 'unknown', platform: null, place: null }, null],
  ] as const)('%o is %s', (item, expected) => {
    expect(whereWords(item)).toBe(expected)
  })
})

describe('the people on it', () => {
  it.each([
    [['Sam'], 0, 'Sam'],
    [['Sam', 'Priya', 'Jo Sample'], 2, 'Sam, Priya, Jo Sample, +2 more'],
    [[], 0, null],
    // HubSpot knows how many, and no names.
    [[], 1, '1 person'],
    [[], 4, '4 people'],
  ])('%o and %i more', (people, more, expected) => {
    expect(peopleWords({ people, more_people: more })).toBe(expected)
  })

  it('whose it is', () => {
    expect(whoseWords({ mine: true, owner_name: 'Jo Sample' })).toBe('You')
    expect(whoseWords({ mine: false, owner_name: 'Priya' })).toBe('Priya')
    expect(whoseWords({ mine: false, owner_name: null })).toBeNull()
    expect(whoseWords({ mine: false, owner_name: ' ' })).toBeNull()
  })
})

describe('how far it is', () => {
  it.each([
    ['to_prepare', null, 'Not started', "Its pre-read isn't started."],
    ['to_prepare', draft('drafting'), 'Drafting', 'Its pre-read is being drafted.'],
    ['to_prepare', draft('failed'), 'Draft failed', "Its pre-read couldn't be drafted."],
    ['ready', draft('draft'), 'Ready', 'Its pre-read is ready.'],
    ['ready', draft('sent'), 'Sent', 'Its pre-read is ready.'],
    // A booking with no company can't have one.
    ['ready', null, 'None needed', 'It needs no pre-read.'],
    ['needs_follow_up', null, 'None', 'It ended, and nothing is written about it yet.'],
    ['done', draft('sent'), 'Sent', 'It ended, and nothing is left to do.'],
    ['no_notes', null, 'None', 'It ended more than 7 days ago, and nothing was written about it.'],
    ['cancelled', null, 'None', 'It was called off.'],
  ] as const)('%s', (step, preRead, pre, note) => {
    expect(preReadWords({ step, pre_read: preRead })).toBe(pre)
    expect(stepNote({ step, pre_read: preRead })).toBe(note)
  })

  it('says each step and each follow-up in its own words (choice 14)', () => {
    expect(Object.values(STEP_WORDS)).toEqual([
      'To prepare',
      'Ready',
      'Needs follow-up',
      'Done',
      'No notes',
      'Cancelled',
    ])
    const words = Object.values(FOLLOW_UP_WORDS)
    expect(new Set(words).size).toBe(words.length)
  })
})

describe('without Outlook', () => {
  it('says the plan’s own sentence, for the time on the screen', () => {
    expect(connectLine('week')).toBe('Connect Outlook to see the rest of your week.')
    expect(connectLine('day')).toBe('Connect Outlook to see the rest of your day.')
    expect(connectLine('month')).toBe('Connect Outlook to see the rest of your month.')
    expect(reconnectLine('week')).toBe(
      'Microsoft no longer accepts the saved sign-in. Connect Outlook to see the rest of your week.',
    )
  })
})
