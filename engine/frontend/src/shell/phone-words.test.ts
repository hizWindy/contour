// @vitest-environment node
/**
 * Part 5's words test (PLAN-V33 "Words on screen", the phone Home). It checks the plan's words for
 * the phone Home, word for word, so a change to them is made on purpose: Needs you today and its
 * big number, the quick actions, Your work, each project's status line, and the Menu.
 *
 * It also reads every piece of text in Part 5's files (`test/plan-words.ts`, the pattern of Part
 * 2's `voice-words.test.ts`), and fails on a deal's rating by its colour (like "Red"), a fact id
 * like "C1", and any ranking of people.
 */
import { describe, expect, it } from 'vitest'
import { thingsLine, thingsNeedYou, thingsNoun } from '@/apps/assistant/needs-you-lines'
import { CALLS_TO_CONFIRM, MEETINGS_TODAY, PRE_READS_TO_FILL } from '@/apps/assistant/status'
import { meeting, step, task, today } from '@/apps/assistant/today/fixtures'
import { nextUpList } from '@/apps/assistant/today/rows'
import { ADD_A_STEP, CONFIRM, DONE, OPEN } from '@/apps/assistant/today/words'
import { LOG_A_CALL, NEEDS_YOU_TODAY, SEE_ALL_IN_TODAY, SPEAK } from '@/apps/assistant/words'
import { FIND_A_COMPANY } from '@/apps/companies/home-words'
import { ACCOUNTS_WORTH_A_CALL, CALLS_PREPPED_TODAY } from '@/apps/companies/status'
import { LOG_A_CALL as CTRL_K_LOG_A_CALL } from '@/apps/companies/words'
import { DEALS_NEED_A_NEXT_STEP } from '@/apps/deals/status'
import { START_A_RUN } from '@/apps/lead-finder/home-words'
import { LEADS_WORTH_A_LOOK } from '@/apps/lead-finder/status'
import { REPORTS_BEING_WRITTEN, REPORTS_READY_THIS_WEEK } from '@/apps/research/status'
import { SPEAK as TOP_BAR_SPEAK } from '@/apps/assistant/voice/words'
import {
  collect,
  FACT_ID,
  isAppSource,
  saysColour,
  saysRanking,
  textsOf,
  where,
} from '@/test/plan-words'
import { YOUR_WORK } from './home-words'
import { NOTHING_NEW, statusOf, type StatusWords } from './status-facts'

/** Part 5's own files: the phone Home, the status lines, the sheets and the Menu. */
const PART_5_FILES = [
  'shell/home.tsx',
  'shell/home-data.ts',
  'shell/home-words.ts',
  'shell/phone-home.tsx',
  'shell/top-bar.tsx',
  'shell/open-state.ts',
  'shell/bottom-menu.tsx',
  'shell/menu-list.ts',
  'shell/status-facts.ts',
  'shell/status-line.tsx',
  'shell/late-summary.ts',
  'apps/assistant/needs-you.tsx',
  'apps/assistant/needs-you-phone.tsx',
  'apps/assistant/needs-you-lines.ts',
  'apps/assistant/needs-you-rows.tsx',
  'apps/assistant/words.ts',
  'apps/assistant/summary.tsx',
  'apps/assistant/status.ts',
  'apps/companies/home-words.ts',
  'apps/companies/summary.tsx',
  'apps/companies/status.ts',
  'apps/research/summary.tsx',
  'apps/research/status.ts',
  'apps/deals/summary.tsx',
  'apps/deals/status.ts',
  'apps/lead-finder/summary.tsx',
  'apps/lead-finder/status.ts',
  'apps/dashboards/summary.tsx',
]

const files = [...PART_5_FILES, ...collect('components/bottom-sheet')].filter(isAppSource).sort()
const texts = files.flatMap(textsOf)

/** A status line in plain words, with its bold part in stars: "**2 deals** need a next step". */
function line(count: number, words: StatusWords): string {
  const status = statusOf([{ count, ...words }])
  if (status.kind === 'nothing_new') return NOTHING_NEW
  if (status.kind !== 'fact') return ''
  return `**${status.strong}** ${status.tail}`
}

describe('the phone Home’s words (PLAN-V33 "Words on screen")', () => {
  it('Needs you today: the title, "4 things" ("1 thing"), and "See all in Today"', () => {
    expect(NEEDS_YOU_TODAY).toBe('Needs you today')
    expect(`4 ${thingsNoun(4)}`).toBe('4 things')
    expect(`1 ${thingsNoun(1)}`).toBe('1 thing')
    expect(SEE_ALL_IN_TODAY).toBe('See all in Today')
  })

  it('a screen reader hears "4 things need you today"', () => {
    expect(thingsNeedYou(4)).toBe('4 things need you today')
    expect(thingsNeedYou(1)).toBe('1 thing needs you today')
  })

  it('the line names the things, like "2 calls to confirm, 1 meeting at 2:00 pm, 1 deal step"', () => {
    const day = today({
      tasks: [],
      meetings: [meeting({ starts_at: '2026-11-19T14:00:00+11:00' })],
      calls: { to_confirm: 2, needs_look: 0 },
      deals: [],
      deal_steps: [step()],
    })
    const items = nextUpList(day, { now: new Date('2026-11-19T13:00:00+11:00') })
    expect(thingsLine(items)).toBe('1 meeting at 2:00 pm, 1 deal step, 2 calls to confirm')
    const more = today({ tasks: [task()], meetings: [meeting()], deal_steps: [step()] })
    expect(thingsLine(nextUpList(more, { now: new Date('2026-11-19T09:00:00+11:00') }))).toBe(
      '1 overdue task, 1 meeting at 10:00 am, 1 deal step and 3 more',
    )
  })

  it('the sheet’s buttons: Confirm, Open, Add a step or Done', () => {
    expect([CONFIRM, OPEN, ADD_A_STEP, DONE]).toEqual(['Confirm', 'Open', 'Add a step', 'Done'])
  })

  it('the quick actions and Your work: Speak, Find a company, Start a run, Log a call', () => {
    expect([SPEAK, FIND_A_COMPANY, START_A_RUN, LOG_A_CALL, YOUR_WORK]).toEqual([
      'Speak',
      'Find a company',
      'Start a run',
      'Log a call',
      'Your work',
    ])
    // The same words as the top bar's Speak and Ctrl+K's Log a call.
    expect(SPEAK).toBe(TOP_BAR_SPEAK)
    expect(LOG_A_CALL).toBe(CTRL_K_LOG_A_CALL)
  })

  it('each status line, with the number and what it counts in bold, and "Nothing new"', () => {
    expect(line(9, LEADS_WORTH_A_LOOK)).toBe('**9 leads** worth a look')
    expect(line(12, ACCOUNTS_WORTH_A_CALL)).toBe('**12 accounts** worth a call this month')
    expect(line(3, CALLS_PREPPED_TODAY)).toBe('**3 calls** prepped today')
    expect(line(1, REPORTS_BEING_WRITTEN)).toBe('**1 report** being written')
    expect(line(2, REPORTS_READY_THIS_WEEK)).toBe('**2 reports** ready this week')
    expect(line(2, DEALS_NEED_A_NEXT_STEP)).toBe('**2 deals** need a next step')
    expect(line(2, CALLS_TO_CONFIRM)).toBe('**2 calls** to confirm')
    expect(line(1, PRE_READS_TO_FILL)).toBe('**1 pre-read** to fill')
    expect(line(1, MEETINGS_TODAY)).toBe('**1 meeting** today')
    expect(line(0, MEETINGS_TODAY)).toBe('Nothing new')
  })

  it('one and many differ: "1 deal needs", "2 deals need"', () => {
    expect(line(1, DEALS_NEED_A_NEXT_STEP)).toBe('**1 deal** needs a next step')
    expect(line(2, DEALS_NEED_A_NEXT_STEP)).toBe('**2 deals** need a next step')
  })
})

describe('what the phone Home never says', () => {
  it('reads Part 5’s files, and sees their words', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'shell/phone-home.tsx',
        'apps/assistant/needs-you-phone.tsx',
        'components/bottom-sheet/bottom-sheet.tsx',
      ]),
    )
    expect(files.some((file) => file.includes('.test.'))).toBe(false)
    const said = texts.map(({ text }) => text.trim())
    for (const words of ['Menu', 'Nothing new', 'Your work', 'Needs you today', 'Log a call']) {
      expect(said).toContain(words)
    }
  })

  it.each([
    { what: 'a deal’s rating by its colour', says: saysColour },
    { what: 'a fact id like C1', says: (text: string) => FACT_ID.test(text) },
    { what: 'a ranking of people', says: saysRanking },
  ])('never says $what', ({ says }) => {
    expect(texts.filter(({ text }) => says(text)).map(where)).toEqual([])
  })
})
