// @vitest-environment node
/**
 * The meeting screen's words (PLAN-V38 "Words on screen", Start meeting, and choices 23 to 25),
 * word for word, so a change to them is made on purpose. It also reads every piece of text in the
 * folder, as `test/screen-words.test.ts` does, and fails on "Claude", an em dash, a deal's rating
 * by its colour, a fact id and a ranking of people (`test/page-words.ts`).
 */
import { describe, expect, it } from 'vitest'
import { appFiles, NEVER_SAID, textsOf, where } from '@/test/page-words'
import { MENU_HIDDEN, SO_FAR } from '../kit/words'
import {
  addWords,
  AI_HEARD,
  arrivedWords,
  changeWords,
  clockWords,
  END_AND_CHECK,
  END_MEETING,
  LAST_ACTIONS,
  LISTENING,
  nextWords,
  NO_MEETING_RUNNING,
  NOT_NOW,
  NOTHING_TO_DISCUSS,
  ofWords,
  openWords,
  placeWords,
  PREVIOUS,
  progressWords,
  SAVED_HERE,
  START_MEETING,
  TALK,
  TYPE_HINT,
  waitToEndWords,
  WHO_OWNS,
  AGREE,
} from './words'

const files = appFiles(
  ['apps/strategy-meeting/meeting'],
  ['apps/strategy-meeting/start-meeting.ts'],
)
const texts = files.flatMap(textsOf)

describe('the plan’s words for Start meeting', () => {
  it('the prototype’s, word for word', () => {
    expect([MENU_HIDDEN, LAST_ACTIONS, AGREE, TALK, LISTENING, AI_HEARD, NOT_NOW, SO_FAR]).toEqual([
      'The menu is hidden so the list fills a shared screen.',
      "Last meeting's actions",
      'What did we agree?',
      'Talk',
      'Listening… tap to stop',
      'AI heard:',
      'Not now',
      'So far',
    ])
    expect(addWords(1)).toBe('Add')
    expect(addWords(2)).toBe('Add both')
    expect(END_AND_CHECK).toBe('End meeting and check the minutes')
    expect(TYPE_HINT).toBe('For example: Jo sends the layout by Friday')
  })

  it('the top bar and the foot, built from the meeting', () => {
    expect(clockWords(22 * 60 + 14)).toBe('22:14')
    expect(clockWords(3600 + 2 * 60 + 14)).toBe('1:02:14')
    expect(clockWords(-5)).toBe('0:00')
    expect(progressWords(4, 18, 3)).toBe('4 of 18 discussed · 3 actions')
    expect(progressWords(1, 18, 1)).toBe('1 of 18 discussed · 1 action')
    expect(END_MEETING).toBe('End meeting')
    expect(PREVIOUS).toBe('Previous')
    expect(placeWords(1, 19)).toBe('2 of 19')
    expect(nextWords('Northwind')).toBe('Next: Northwind')
    expect(arrivedWords(1, 19, 'Northwind')).toBe('2 of 19: Northwind')
    expect(ofWords(14, 18)).toBe('14 of 18')
  })

  it('this plan’s own', () => {
    expect([NOTHING_TO_DISCUSS, WHO_OWNS, SAVED_HERE]).toEqual([
      'Nothing to discuss',
      'Who owns this?',
      "Saved here. It will send when you're back online.",
    ])
    expect([NO_MEETING_RUNNING, START_MEETING]).toEqual(['No meeting is running.', 'Start meeting'])
  })

  it('the lines this screen adds, for Al-khair’s look', () => {
    expect(openWords(2, 7)).toBe('2 open')
    expect(openWords(0, 7)).toBe('All done')
    expect(openWords(0, 0)).toBe('None')
    expect(waitToEndWords(1)).toBe('1 note still to send. End the meeting once it is sent.')
    expect(waitToEndWords(2)).toBe('2 notes still to send. End the meeting once they are sent.')
    expect(changeWords('Close date', '30 Jan 2027', null)).toBe('Close date: 30 Jan 2027 → Not set')
  })
})

describe('what the meeting screen never says', () => {
  it('reads the folder’s files, not its tests', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'apps/strategy-meeting/meeting/agree.tsx',
        'apps/strategy-meeting/meeting/screen.tsx',
        'apps/strategy-meeting/meeting/words.ts',
        'apps/strategy-meeting/start-meeting.ts',
      ]),
    )
    expect(files.some((file) => /\.test\.tsx?$/.test(file))).toBe(false)
    expect(texts.map(({ text }) => text)).toContain(LISTENING)
  })

  it('says "AI", never "Claude"', () => {
    expect(texts.filter(({ text }) => /\bClaude\b/.test(text)).map(where)).toEqual([])
  })

  it('has no em dash', () => {
    expect(texts.filter(({ text }) => text.includes('—')).map(where)).toEqual([])
  })

  it.each(NEVER_SAID)('never says $what', ({ says }) => {
    expect(texts.filter(({ text }) => says(text)).map(where)).toEqual([])
  })
})
