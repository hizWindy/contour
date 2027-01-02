/**
 * The weekly report's rules (PLAN-V35 T5-2), each on its own: which weeks the page lists, which
 * one shows, what a week's row says, who wrote an answer, when there is a Draft button (never a
 * dead one), and when Send can be pressed. And since PLAN-V41: which of AI's lines wait beside an
 * answer, when sending is early (T3-6), and which words a send says this page showed (T3-9).
 */
import { describe, expect, it } from 'vitest'
import type { WeeklyReport } from '@/api/hooks/weekly-reports'
import {
  aiAnswers,
  aiOffReport,
  answers,
  dailyReport,
  draftingReport,
  dueAt,
  failedReport,
  LAST_WEEK,
  notOnList,
  report,
  sentReport,
  THIS_WEEK,
  weeks,
} from './fixtures'
import {
  addDays,
  ANSWER_MAX_CHARS,
  answerBy,
  askedWeek,
  draftOf,
  editedAtToSend,
  hasAiWords,
  pickWeek,
  sendBlockOf,
  sentEarly,
  waitingOf,
  weekSearch,
  weeksOf,
  weekStateOf,
  withLine,
} from './rules'

const EARLIER = '2026-11-16'

describe('the weeks on the page', () => {
  it('moves a day by whole days, across a month and a year', () => {
    expect(addDays('2026-12-07', -7)).toBe('2026-11-30')
    expect(addDays('2026-12-07', 6)).toBe('2026-12-13')
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04')
  })

  it('gives this week and last week a place, with or without a report', () => {
    const entries = weeksOf(weeks({ reports: [] }))
    expect(entries.map((entry) => [entry.start, entry.end, entry.which, entry.report])).toEqual([
      [THIS_WEEK, '2026-12-13', 'this', null],
      [LAST_WEEK, '2026-12-06', 'last', null],
    ])
  })

  it('lists every earlier week that has a report, the newest first, each once', () => {
    const entries = weeksOf(
      weeks({
        reports: [
          sentReport({ week_start: EARLIER }),
          report(),
          sentReport({ week_start: LAST_WEEK }),
        ],
      }),
    )
    expect(entries.map((entry) => [entry.start, entry.which])).toEqual([
      [THIS_WEEK, 'this'],
      [LAST_WEEK, 'last'],
      [EARLIER, 'earlier'],
    ])
  })

  it('lists only the reports someone not on the list already has', () => {
    expect(weeksOf(notOnList())).toEqual([])
    const entries = weeksOf(notOnList({ reports: [sentReport({ week_start: EARLIER })] }))
    expect(entries.map((entry) => entry.start)).toEqual([EARLIER])
  })
})

describe('the week on screen', () => {
  it('reads a day from the address, and nothing else', () => {
    expect(askedWeek('2026-11-30')).toBe('2026-11-30')
    expect(askedWeek('next')).toBeNull()
    expect(askedWeek(null)).toBeNull()
    expect(weekSearch('2026-11-30')).toBe('?week=2026-11-30')
  })

  it('is the week the address asks for, when the page has it', () => {
    const entries = weeksOf(weeks({ reports: [report(), sentReport({ week_start: EARLIER })] }))
    expect(pickWeek(entries, EARLIER)?.start).toBe(EARLIER)
    // A week the page doesn't have: this week.
    expect(pickWeek(entries, '2020-01-06')?.start).toBe(THIS_WEEK)
  })

  /** The week the page opens on with no week in its address, for these reports. */
  const opened = (reports: WeeklyReport[]): string | undefined => {
    const data = weeks({ reports })
    return pickWeek(weeksOf(data), null, data.opens_on)?.start
  }

  it("is last week's while its report isn't sent, also once this week's is there", () => {
    expect(opened([report({ week_start: LAST_WEEK })])).toBe(LAST_WEEK)
    // AI fills this week's in from Monday on, so it is nearly always there.
    expect(opened([dailyReport(), report({ week_start: LAST_WEEK })])).toBe(LAST_WEEK)
  })

  it("is this week's once last week's is sent, and when there was none", () => {
    expect(opened([dailyReport(), sentReport({ week_start: LAST_WEEK })])).toBe(THIS_WEEK)
    expect(opened([dailyReport()])).toBe(THIS_WEEK)
    expect(opened([])).toBe(THIS_WEEK)
  })

  it('is the week in the address all the same, and this week when the server names none', () => {
    const entries = weeksOf(weeks({ reports: [report(), report({ week_start: LAST_WEEK })] }))
    expect(pickWeek(entries, THIS_WEEK, LAST_WEEK)?.start).toBe(THIS_WEEK)
    expect(pickWeek(entries, null)?.start).toBe(THIS_WEEK)
  })

  it('is the newest report of someone not on the list, or none', () => {
    expect(pickWeek(weeksOf(notOnList()), null)).toBeNull()
    const entries = weeksOf(notOnList({ reports: [sentReport({ week_start: EARLIER })] }))
    expect(pickWeek(entries, null)?.start).toBe(EARLIER)
  })
})

describe("a week's row", () => {
  it('says where its report stands', () => {
    expect(weekStateOf(null)).toBe('none')
    expect(weekStateOf(draftingReport())).toBe('drafting')
    expect(weekStateOf(report())).toBe('unsent')
    expect(weekStateOf(failedReport())).toBe('unsent')
    expect(weekStateOf(sentReport())).toBe('sent')
  })
})

describe('who wrote an answer', () => {
  const [wins] = aiAnswers()

  it("is AI while the words are AI's lines, and the person once they differ", () => {
    if (!wins) throw new Error('no answer')
    expect(answerBy(wins, wins.text)).toBe('ai')
    expect(answerBy(wins, `${wins.text}  `)).toBe('ai')
    expect(answerBy(wins, `${wins.text} And one more.`)).toBe('you')
  })

  it('has no mark for an empty box, or for words AI never wrote', () => {
    if (!wins) throw new Error('no answer')
    expect(answerBy(wins, '  ')).toBeNull()
    expect(answerBy({ ai_lines: [] }, 'My own words.')).toBeNull()
  })

  it("knows whether any answer still holds AI's words", () => {
    const all = aiAnswers()
    const texts = { wins: all[0]?.text ?? '', help: 'Mine.', focus: '' }
    expect(hasAiWords(all, texts)).toBe(true)
    expect(hasAiWords(all, { wins: 'Mine.', help: 'Mine.', focus: 'Mine.' })).toBe(false)
    expect(hasAiWords(answers({ wins: 'Mine.' }), { wins: 'Mine.', help: '', focus: '' })).toBe(
      false,
    )
  })
})

describe("AI's lines that wait beside an answer", () => {
  const waiting = ['Northwind agreed to meet.', 'Sample Labs asked for a floor plan.']

  it('are the ones not in the box yet, whatever their spaces and capitals', () => {
    expect(waitingOf({ waiting }, 'My own words.')).toEqual(waiting)
    // Added a moment ago: it leaves before the save has landed.
    expect(waitingOf({ waiting }, 'My own words.\nnorthwind  agreed to meet.')).toEqual([
      'Sample Labs asked for a floor plan.',
    ])
    // Part of a longer line isn't the line.
    expect(waitingOf({ waiting }, 'Northwind agreed to meet. Twice.')).toEqual(waiting)
    expect(waitingOf({ waiting }, waiting.join('\n'))).toEqual([])
  })

  it('are none when the server sends none', () => {
    expect(waitingOf({}, '')).toEqual([])
    expect(waitingOf({ waiting: [] }, '')).toEqual([])
  })

  it('go under the words when added, or start an empty answer', () => {
    expect(withLine('My own words.\n', 'One more.')).toBe('My own words.\nOne more.')
    expect(withLine('  ', 'One more.')).toBe('One more.')
  })
})

describe('the Draft button', () => {
  const data = weeks({ reports: [] })

  it('is "Draft it now" for this week or last week with no report', () => {
    expect(draftOf({ which: 'this', report: null }, data, true)).toBe('first')
    expect(draftOf({ which: 'last', report: null }, data, true)).toBe('first')
    expect(draftOf({ which: 'earlier', report: null }, data, true)).toBeNull()
  })

  it("follows the server's word on this week", () => {
    expect(draftOf({ which: 'this', report: null }, { ...data, can_draft: false }, true)).toBeNull()
  })

  it('is "Draft it again" only after a draft that failed', () => {
    expect(draftOf({ which: 'this', report: failedReport() }, data, true)).toBe('again')
    expect(
      draftOf({ which: 'this', report: failedReport({ can_draft: false }) }, data, true),
    ).toBeNull()
  })

  it('is never there once a report came back with no AI text: no dead button', () => {
    // AI switched off: the server still says a draft could be asked for, and the page doesn't.
    expect(draftOf({ which: 'this', report: aiOffReport() }, data, true)).toBeNull()
    expect(draftOf({ which: 'this', report: report() }, data, true)).toBeNull()
    expect(draftOf({ which: 'this', report: draftingReport() }, data, true)).toBeNull()
    expect(draftOf({ which: 'this', report: sentReport() }, data, true)).toBeNull()
  })

  it('stays on a week that holds only AI\'s daily lines: "Draft it now"', () => {
    expect(draftOf({ which: 'this', report: dailyReport() }, data, true)).toBe('first')
    expect(
      draftOf({ which: 'last', report: dailyReport({ week_start: LAST_WEEK }) }, data, true),
    ).toBe('first')
    // The server starts no older week, and none for someone it was switched off for.
    expect(draftOf({ which: 'earlier', report: dailyReport() }, data, true)).toBeNull()
    expect(
      draftOf({ which: 'this', report: dailyReport({ can_draft: false }) }, data, true),
    ).toBeNull()
    expect(draftOf({ which: 'this', report: dailyReport() }, data, false)).toBeNull()
  })

  it('goes from a week of daily lines when AI drafting is switched off: it would do nothing', () => {
    const off = { ...data, ai_enabled: false }
    expect(draftOf({ which: 'this', report: dailyReport() }, off, true)).toBeNull()
    // A week with no report still gets its numbers from it.
    expect(draftOf({ which: 'this', report: null }, off, true)).toBe('first')
  })

  it('is never there for a Viewer, or for someone not on the list', () => {
    expect(draftOf({ which: 'this', report: null }, data, false)).toBeNull()
    expect(draftOf({ which: 'this', report: null }, notOnList(), true)).toBeNull()
  })
})

describe('Send my report', () => {
  it('needs at least one answer', () => {
    expect(sendBlockOf({ wins: '', help: ' ', focus: '\n' })).toBe('empty')
    expect(sendBlockOf({ wins: '', help: 'One thing.', focus: '' })).toBeNull()
  })

  it("can't be pressed while an answer is too long to save", () => {
    const long = 'a'.repeat(ANSWER_MAX_CHARS + 1)
    expect(sendBlockOf({ wins: long, help: '', focus: '' })).toBe('too_long')
    expect(sendBlockOf({ wins: 'a'.repeat(ANSWER_MAX_CHARS), help: '', focus: '' })).toBeNull()
  })

  it.each([
    ['on Wednesday evening', '2026-12-09T07:00:00Z', true],
    ['a minute before Friday at noon', '2026-12-11T00:59:00Z', true],
    ['at noon on Friday', '2026-12-11T01:00:00Z', false],
    ['on the Monday after', '2026-12-14T00:00:00Z', false],
  ])('is early before its Friday at noon: %s', (_, now, early) => {
    expect(sentEarly({ due_at: dueAt(THIS_WEEK) }, Date.parse(now))).toBe(early)
  })

  it("isn't early when the server doesn't say when the report is due", () => {
    expect(sentEarly({}, 0)).toBe(false)
  })
})

describe('the words a send says this page showed', () => {
  /** The report with these words, last changed at this second. Null: never changed. */
  const at = (second: number | null, texts: Parameters<typeof answers>[0]) => ({
    edited_at: second === null ? null : `2026-12-11T03:10:${String(second).padStart(2, '0')}Z`,
    answers: answers(texts),
  })
  const before = { wins: 'A', help: 'B', focus: 'C' }
  const pressed = (second: number | null) => {
    const { edited_at: editedAt, answers: shown } = at(second, before)
    return { editedAt, answers: shown }
  }
  const time = (second: number | null) => at(second, {}).edited_at

  it.each([
    ['nothing was saved here: the one on the page', pressed(null), {}, time(null)],
    ['nothing was saved here since: the one on the page', pressed(5), {}, time(5)],
    [
      'an older save of this page: the one on the page, which is newer',
      pressed(5),
      { wins: at(3, { ...before, wins: 'A' }) },
      time(5),
    ],
    [
      "this page's own save since: that one",
      pressed(5),
      { wins: at(6, { ...before, wins: 'A, and more' }) },
      time(6),
    ],
    [
      'two boxes saved since, and the first has the older copy of the second: the newest one',
      pressed(5),
      {
        wins: at(6, { ...before, wins: 'A, and more' }),
        help: at(7, { ...before, wins: 'A, and more', help: 'B, and more' }),
      },
      time(7),
    ],
    [
      "another tab's words are in the save, in a box not saved here: the older one",
      pressed(5),
      { wins: at(7, { ...before, wins: 'A, and more', focus: 'From the other tab' }) },
      time(5),
    ],
    [
      "another tab's words are in the newest of two saves: the older one",
      pressed(null),
      {
        wins: at(6, { ...before, wins: 'A, and more' }),
        help: at(8, { wins: 'From the other tab', help: 'B, and more', focus: 'C' }),
      },
      time(null),
    ],
  ])('%s', (_, asked, saves, expected) => {
    expect(editedAtToSend(asked, saves)).toBe(expected)
  })
})
