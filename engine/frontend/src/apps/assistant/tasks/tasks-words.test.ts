// @vitest-environment node
/**
 * Part 3's words test (PLAN-V33 "Words on screen", Tasks). It checks the plan's words for the Tasks
 * page and Today's link to it, word for word, so a change to them is made on purpose.
 *
 * It also reads every piece of text on the Tasks page (`apps/assistant/tasks/`) and the parts it
 * shares with Today (the row's shell, the Done hook), as `test/screen-words.test.ts` does, and
 * fails on a deal's rating by its colour (like "Red"), a fact id (like "C1"), and any ranking of
 * people (`test/page-words.ts`).
 */
import { describe, expect, it } from 'vitest'
import { appFiles, NEVER_SAID, saysColour, saysRanking, textsOf, where } from '@/test/page-words'
import { DONE, UNDO } from '../today/words'
import { SEE_ALL_TASKS, TASKS } from '../words'
import {
  ASSIGNED_NOTE,
  capWords,
  GROUP_WORDS,
  KIND_FILTER_WORDS,
  LOG_A_CALL,
  longDayWords,
  movedWords,
  MOVE_IT_TO,
  NEXT_MONDAY,
  NO_OPEN_TASKS,
  NO_TASKS_MATCH,
  onlyOwnerWords,
  OPEN_AGAIN,
  OPEN_THE_COMPANY,
  PICK_A_DAY,
  SEARCH_TASKS,
  TOMORROW,
  VIEW_WORDS,
  WRITE_THE_EMAIL,
} from './words'

/** Part 3's folder, and what it shares with Today. */
const PART_3_FOLDERS = ['apps/assistant/tasks']
const PART_3_SHARED = [
  'apps/assistant/today/row-shell.tsx',
  'apps/assistant/today/use-done.ts',
  'apps/assistant/paths.ts',
  'apps/assistant/words.ts',
]

const files = appFiles(PART_3_FOLDERS, PART_3_SHARED)
const texts = files.flatMap(textsOf)

describe('the Tasks page’s words (PLAN-V33 "Words on screen")', () => {
  it('the menu row and the title, and Today’s link', () => {
    expect(TASKS).toBe('Tasks')
    expect(SEE_ALL_TASKS).toBe('See all tasks')
  })

  it('the groups', () => {
    expect(Object.values(GROUP_WORDS)).toEqual([
      'Overdue',
      'Today',
      'This week',
      'Later',
      'No date',
      'Done lately',
    ])
  })

  it('the filters and the search', () => {
    expect(Object.values(VIEW_WORDS)).toEqual(['Mine', 'My team', 'Assigned by me'])
    expect(Object.values(KIND_FILTER_WORDS)).toEqual(['Calls', 'Emails', 'To-dos'])
    expect(SEARCH_TASKS).toBe('Search tasks or companies')
  })

  it('the buttons', () => {
    expect([
      DONE,
      OPEN_AGAIN,
      MOVE_IT_TO,
      TOMORROW,
      NEXT_MONDAY,
      PICK_A_DAY,
      LOG_A_CALL,
      WRITE_THE_EMAIL,
      OPEN_THE_COMPANY,
    ]).toEqual([
      'Done',
      'Open again',
      'Move it to',
      'Tomorrow',
      'Next Monday',
      'Pick a day',
      'Log a call',
      'Write the email',
      'Open the company',
    ])
  })

  it('a teammate’s task, and Assigned by me', () => {
    expect(onlyOwnerWords('Jo Sample')).toBe('Only Jo Sample can change this task.')
    expect(ASSIGNED_NOTE).toBe(
      "Tasks you gave through Contour. Tasks made in HubSpot itself don't show here.",
    )
  })

  it('empty, with a filter, and at the cap', () => {
    expect(NO_OPEN_TASKS).toBe('No open tasks.')
    expect(NO_TASKS_MATCH).toBe('No tasks match.')
    expect(capWords(500)).toBe('Showing the first 500 tasks.')
  })

  it('the toast after a move, with Undo', () => {
    // Wednesday is day 3 of the week (Monday is 1); `rows.test.ts` checks the day's own weekday.
    expect(movedWords(longDayWords(3, '9 Dec'))).toBe('Moved to Wednesday 9 Dec.')
    expect(UNDO).toBe('Undo')
  })
})

describe('what the Tasks page never says', () => {
  it('reads the page’s files and the parts it shares with Today, and sees their words', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'apps/assistant/tasks/index.tsx',
        'apps/assistant/tasks/panel.tsx',
        'apps/assistant/tasks/row.tsx',
        'apps/assistant/tasks/words.ts',
        'apps/assistant/today/row-shell.tsx',
      ]),
    )
    expect(files.some((file) => /\.test\.tsx?$/.test(file))).toBe(false)
    const said = texts.map(({ text }) => text)
    for (const words of [
      SEARCH_TASKS,
      ASSIGNED_NOTE,
      NO_OPEN_TASKS,
      NO_TASKS_MATCH,
      SEE_ALL_TASKS,
    ]) {
      expect(said).toContain(words)
    }
  })

  it('catches a colour, a fact id and a ranking, and leaves the page’s own words alone', () => {
    expect(saysColour('Red')).toBe(true)
    expect(saysRanking('Top rep this week: Jo Sample')).toBe(true)
    expect(saysRanking('You rank 2nd in your team this week')).toBe(true)
    for (const words of [
      ...Object.values(GROUP_WORDS),
      ...Object.values(VIEW_WORDS),
      onlyOwnerWords('Jo Sample'),
      ASSIGNED_NOTE,
      'For Jo Sample',
    ]) {
      expect(
        NEVER_SAID.some(({ says }) => says(words)),
        words,
      ).toBe(false)
    }
  })

  it.each(NEVER_SAID)('never says $what', ({ says }) => {
    expect(texts.filter(({ text }) => says(text)).map(where)).toEqual([])
  })
})
