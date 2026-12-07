/**
 * The weekly report's rules (PLAN-V35 T5-2), each on its own: which weeks the page lists, which
 * one shows, what a week's row says, who wrote an answer, when there is a Draft button (never a
 * dead one), and when Send can be pressed.
 */
import { describe, expect, it } from 'vitest'
import {
  aiAnswers,
  aiOffReport,
  answers,
  draftingReport,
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
  hasAiWords,
  pickWeek,
  sendBlockOf,
  weekSearch,
  weeksOf,
  weekStateOf,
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

  it("is last week's on a Monday, while its report isn't sent", () => {
    const entries = weeksOf(weeks({ reports: [report({ week_start: LAST_WEEK })] }))
    expect(pickWeek(entries, null)?.start).toBe(LAST_WEEK)
  })

  it("is this week's when both aren't sent, and this week when nothing waits", () => {
    const both = weeksOf(weeks({ reports: [report(), report({ week_start: LAST_WEEK })] }))
    expect(pickWeek(both, null)?.start).toBe(THIS_WEEK)
    const sent = weeksOf(weeks({ reports: [sentReport({ week_start: LAST_WEEK })] }))
    expect(pickWeek(sent, null)?.start).toBe(THIS_WEEK)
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
})
