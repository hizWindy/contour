// @vitest-environment node
/**
 * Part 4's words test (PLAN-V33 "Words on screen", Today). It checks the plan's words for Today's
 * tiles, word for word, so a change to them is made on purpose. One differs from the plan, on
 * purpose: the money reads "A$250,000", as DESIGN.md's "Money reads one way" writes it (TBC).
 *
 * It also reads every piece of text in Today's folder (`apps/assistant/today/`), the phone's tabs
 * and the parts Today shares (Home's lines, the reason line), as `test/screen-words.test.ts` does,
 * and fails on a deal's rating by its colour (like "Red"), a fact id (like "C1"), and any ranking
 * of people (`test/page-words.ts`): My week shows my own numbers only.
 */
import { describe, expect, it } from 'vitest'
import type { TodayNextMeeting } from '@/api/types'
import { LOG_A_CALL } from '@/apps/companies/words'
import { WORTH_A_CALL_THIS_MONTH } from '@/apps/research/account-words'
import { appFiles, NEVER_SAID, saysColour, saysRanking, textsOf, where } from '@/test/page-words'
import { TASKS, TODAY_PURPOSE } from '../words'
import { context, nextMeeting } from './fixtures'
import { contextLines, noMeetingsLine } from './context'
import {
  callsToConfirmTail,
  callsWeekWords,
  dealMovedWords,
  DONE,
  DRAFT_PRE_READ,
  firstMeetingsWords,
  lastContactLine,
  MY_WEEK,
  newLeadsWords,
  newsWords,
  NEXT_UP,
  NOT_NOW,
  NOTHING_NEEDS_YOU,
  OPEN_THE_DEAL,
  OPEN_THE_PRE_READ,
  PRE_READ_DOTS,
  PRE_READ_STATES,
  preReadsSentWords,
  SEE_ALL,
  tasksDoneWords,
  THEN,
  TODAY_TAIL,
  tomorrowMeetingsWords,
  tomorrowMoreWords,
  UNDO,
  WAITING_ON_YOU,
  YOUR_DAY,
} from './words'

/** Part 4's folder, and what Today shares with other pages. */
const PART_4_FOLDERS = ['apps/assistant/today']
const PART_4_SHARED = [
  'apps/assistant/tabs.tsx',
  'apps/assistant/needs-you-lines.ts',
  'apps/assistant/words.ts',
  'apps/research/reason.tsx',
]

/** A next meeting at this moment, at Northwind unless it says so. */
function next(startsAt: string, company = 'Northwind'): TodayNextMeeting {
  return nextMeeting({ starts_at: startsAt, company: { key: '301', name: company } })
}

const files = appFiles(PART_4_FOLDERS, PART_4_SHARED)
const texts = files.flatMap(textsOf)

describe('Today’s words (PLAN-V33 "Words on screen")', () => {
  it('the tiles', () => {
    expect([
      NEXT_UP,
      THEN,
      YOUR_DAY,
      tomorrowMoreWords(2),
      TASKS,
      `${String(5)} ${TODAY_TAIL}`,
      WAITING_ON_YOU,
      MY_WEEK,
      WORTH_A_CALL_THIS_MONTH,
      SEE_ALL,
    ]).toEqual([
      'Next up',
      'Then:',
      'Your day',
      'Tomorrow: 2 more',
      'Tasks',
      '5 today',
      'Waiting on you',
      'My week',
      'Worth a call this month',
      'See all',
    ])
  })

  it('Next up’s buttons', () => {
    expect([
      LOG_A_CALL,
      OPEN_THE_PRE_READ,
      DRAFT_PRE_READ,
      OPEN_THE_DEAL,
      DONE,
      NOT_NOW,
      UNDO,
    ]).toEqual([
      'Log a call',
      'Open the pre-read',
      'Draft the pre-read',
      'Open the deal',
      'Done',
      'Not now',
      'Undo',
    ])
  })

  it('Next up’s context, with the money as the site writes it (TBC)', () => {
    expect(lastContactLine('3 weeks ago', 'Send the floor plan.')).toBe(
      "Last contact 3 weeks ago: 'Send the floor plan.'",
    )
    // Three weeks before the test day, a deal of A$250,000 at Proposal.
    expect(contextLines(context(), '2026-11-19')).toEqual([
      "Last contact 3 weeks ago: 'Send the floor plan.'",
      'A$250,000, Proposal',
    ])
  })

  it('a meeting’s pre-read: the words always come with the dot', () => {
    expect(`${PRE_READ_DOTS.ready} ${PRE_READ_STATES.ready}`).toBe('● Pre-read ready')
    expect(`${PRE_READ_DOTS.not_started} ${PRE_READ_STATES.not_started}`).toBe(
      '○ Pre-read not started',
    )
  })

  it('My week, with and without a target', () => {
    expect([callsWeekWords(12, 14), firstMeetingsWords(2, 4), tasksDoneWords(3)]).toEqual([
      '12 of 14 calls this week',
      '2 of 4 first meetings this month',
      '3 tasks done today',
    ])
    expect(callsWeekWords(12, null)).toBe('12 calls this week')
  })

  it('Since yesterday’s counts', () => {
    expect([
      newLeadsWords(2),
      dealMovedWords('Northwind', 'Proposal'),
      newsWords(1),
      preReadsSentWords(1),
    ]).toEqual([
      '2 new leads',
      'Northwind moved to Proposal',
      '1 company in the news',
      '1 pre-read sent to you',
    ])
  })

  it('a clear day, as today', () => {
    expect(NOTHING_NEEDS_YOU).toBe('Nothing needs you today.')
  })

  it('what Today is for, on Home’s Assistant card: deal steps, not deals to nudge (TBC)', () => {
    expect(TODAY_PURPOSE).toBe(
      'What to do next: your tasks, meetings, calls to confirm and deal steps, the most urgent first.',
    )
  })

  it.each<[string, TodayNextMeeting | null | undefined, string, string]>([
    [
      'the next meeting',
      next('2027-01-12T10:00:00+11:00'),
      '2027-01-04',
      'No meetings today. Next: Tue 12 Jan, 10:00 am, Northwind.',
    ],
    [
      'tomorrow’s (TBC)',
      next('2027-01-05T10:00:00+11:00'),
      '2027-01-04',
      'No meetings today. Next: tomorrow, 10:00 am, Northwind.',
    ],
    [
      'one over New Year, with no year',
      next('2027-01-05T10:00:00+11:00'),
      '2026-12-30',
      'No meetings today. Next: Tue 5 Jan, 10:00 am, Northwind.',
    ],
    [
      'the day it is in Melbourne, not in UTC',
      next('2027-01-11T22:30:00Z'),
      '2027-01-04',
      'No meetings today. Next: Tue 12 Jan, 9:30 am, Northwind.',
    ],
    [
      'a name with its own full stop',
      next('2027-01-12T10:00:00+11:00', 'Sample & Co.'),
      '2027-01-04',
      'No meetings today. Next: Tue 12 Jan, 10:00 am, Sample & Co.',
    ],
    [
      'none ahead',
      { state: 'none', meeting: null },
      '2027-01-04',
      'No meetings today, and none in the next 2 weeks.',
    ],
    ['not known', { state: 'not_known', meeting: null }, '2027-01-04', 'No meetings today.'],
    [
      'found, but nothing came',
      { state: 'found', meeting: null },
      '2027-01-04',
      'No meetings today.',
    ],
    ['a server that doesn’t say', undefined, '2027-01-04', 'No meetings today.'],
    ['no meetings part', null, '2027-01-04', 'No meetings today.'],
  ])('a day with no meetings (PLAN-V41 choice 8): %s', (_name, meeting, day, words) => {
    expect(noMeetingsLine(meeting, day)).toBe(words)
  })

  it('tomorrow’s meetings on a day with none (TBC)', () => {
    expect(tomorrowMeetingsWords(2)).toBe('Tomorrow: 2 meetings')
    expect(tomorrowMeetingsWords(1)).toBe('Tomorrow: 1 meeting')
  })

  it('one and many read right', () => {
    expect(callsToConfirmTail(1)).toBe('call to confirm')
    expect(callsToConfirmTail(3)).toBe('calls to confirm')
    expect(tasksDoneWords(1)).toBe('1 task done today')
    expect(newLeadsWords(1)).toBe('1 new lead')
    expect(newsWords(2)).toBe('2 companies in the news')
  })
})

describe('what Today never says', () => {
  it('reads Today’s files and the parts it shares, and sees their words', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'apps/assistant/today/index.tsx',
        'apps/assistant/today/next-up.tsx',
        'apps/assistant/today/my-week.tsx',
        'apps/assistant/today/words.ts',
        'apps/assistant/tabs.tsx',
      ]),
    )
    expect(files.some((file) => /\.test\.tsx?$/.test(file))).toBe(false)
    const said = texts.map(({ text }) => text)
    for (const words of [NEXT_UP, YOUR_DAY, WAITING_ON_YOU, MY_WEEK, NOTHING_NEEDS_YOU]) {
      expect(said).toContain(words)
    }
  })

  it('catches a colour, a fact id and a ranking, and leaves My week’s own words alone', () => {
    expect(saysColour('Red')).toBe(true)
    expect(saysRanking('You rank 2nd in your team this week')).toBe(true)
    expect(saysRanking('You made more calls than your teammates')).toBe(true)
    for (const words of [
      callsWeekWords(12, 14),
      firstMeetingsWords(2, 4),
      tasksDoneWords(3),
      callsWeekWords(12, null),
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
