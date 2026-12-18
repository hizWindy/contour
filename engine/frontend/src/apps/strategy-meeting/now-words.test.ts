/**
 * Where the meeting's week is, in words (PLAN-V38 choices 15 and 41): the Now tile, the tiles on
 * Status updates and Actions, Home's card and the phone Home's status line, for each phase and
 * person. The meeting is on Tuesday 22 Dec 2026 at 9:00 am, Melbourne's time.
 */
import { describe, expect, it } from 'vitest'
import { DAY_BEFORE, MEETING_DAY, strategyNow } from './now-fixtures'
import {
  actionsThisWeek,
  keyProjectsReady,
  listReady,
  meetingTitle,
  meetingWhen,
  nextDay,
  nowStatus,
  nowWords,
  quarterMoney,
  readiness,
  toCheckWords,
  yoursThisWeek,
} from './now-words'

const EARLIER = '2026-12-17'

describe('the day before the meeting', () => {
  it('asks me to check my updates, with the team beside them', () => {
    expect(nowWords(strategyNow(), { canWrite: true, today: DAY_BEFORE })).toEqual({
      title: 'Your updates for tomorrow',
      figure: '2 to check',
      line: 'Team: 4 of 6 ready.',
      to: '/strategy-meeting/updates',
      go: 'Update now',
      sentence: 'Your updates for tomorrow · 2 to check',
      homeLine: 'Team: 4 of 6 ready.',
    })
  })

  it('says how many of mine are ready once nothing waits for my check', () => {
    const words = nowWords(strategyNow({ to_check: 0, mine_ready: 1 }), {
      canWrite: true,
      today: DAY_BEFORE,
    })
    expect(words.figure).toBe('1 of 2 ready')
    expect(words.sentence).toBe('Your updates for tomorrow · 1 of 2 ready')
  })

  it('only opens Status updates for a Viewer, who may not save an update', () => {
    expect(nowWords(strategyNow(), { canWrite: false, today: DAY_BEFORE }).go).toBe(
      'Open Status updates',
    )
  })

  it("gives the meeting's own line to someone with no project on the list", () => {
    expect(
      nowWords(strategyNow({ mine: 0, to_check: 0 }), { canWrite: true, today: DAY_BEFORE }),
    ).toMatchObject({
      title: 'Strategy meeting tomorrow, 9:00 am',
      figure: '12 of 18 ready',
      line: 'Team: 4 of 6 ready.',
      to: '/strategy-meeting/updates',
      go: 'Open Status updates',
      // Home's card says when the meeting is just above it: its line only adds what's new.
      sentence: '12 of 18 ready',
      homeLine: 'Team: 4 of 6 ready.',
    })
  })
})

describe('on the day', () => {
  it('names the meeting and how much of the list is ready, on Key projects', () => {
    expect(nowWords(strategyNow({ phase: 'day' }), { canWrite: true, today: MEETING_DAY })).toEqual(
      {
        title: 'Strategy meeting today, 9:00 am',
        figure: '12 of 18 ready',
        line: 'Team: 4 of 6 ready.',
        to: '/strategy-meeting',
        go: null,
        sentence: '12 of 18 ready',
        homeLine: 'Team: 4 of 6 ready.',
      },
    )
  })

  it('says now once the meeting is open, on the tile and not again on Home', () => {
    const words = nowWords(strategyNow({ phase: 'day', meeting_open: true }), {
      canWrite: true,
      today: MEETING_DAY,
    })
    expect(words.title).toBe('Strategy meeting now')
    expect(words.sentence).toBe('12 of 18 ready')
  })

  it('says so before the list has a project, and leaves out the team with nobody on it', () => {
    const words = nowWords(strategyNow({ phase: 'day', projects: 0, ready: 0, people: 0 }), {
      canWrite: true,
      today: MEETING_DAY,
    })
    expect(words.figure).toBe('No key projects yet')
    expect(words.sentence).toBe('No key projects yet')
    expect(words.line).toBeNull()
    expect(words.homeLine).toBeNull()
  })
})

describe('after the meeting, until the minutes are sent', () => {
  it('opens Minutes', () => {
    expect(
      nowWords(strategyNow({ phase: 'after', minutes_to_send: true, can_run: true }), {
        canWrite: true,
        today: EARLIER,
      }),
    ).toEqual({
      title: 'Minutes',
      figure: 'Ready to send',
      line: null,
      to: '/strategy-meeting/minutes',
      go: 'Open Minutes',
      sentence: 'Minutes ready to send',
      homeLine: null,
    })
  })
})

describe('the rest of the week', () => {
  it('counts my actions this week, then when the next meeting is, on the tile only', () => {
    expect(
      nowWords(strategyNow({ phase: 'otherwise' }), { canWrite: true, today: EARLIER }),
    ).toEqual({
      title: 'Yours this week',
      figure: '3 actions',
      line: 'Next meeting: Tue 22 Dec, 9:00 am.',
      to: '/strategy-meeting/actions',
      go: 'Open Actions',
      sentence: '3 actions are yours this week',
      // Home's card says when the next meeting is above its line.
      homeLine: null,
    })
  })

  it('says one action, and none, in plain words', () => {
    expect(actionsThisWeek(1)).toBe('1 action is yours this week')
    expect(actionsThisWeek(0)).toBe('No actions are yours this week')
    expect(yoursThisWeek(strategyNow({ my_actions_this_week: 1 }), EARLIER).figure).toBe('1 action')
    expect(yoursThisWeek(strategyNow({ my_actions_this_week: 0 }), EARLIER).figure).toBe(
      'No actions',
    )
  })
})

describe('when the next meeting is', () => {
  it('says now, today, tomorrow or its day, in Melbourne time', () => {
    expect(meetingWhen(strategyNow({ meeting_open: true }), MEETING_DAY)).toBe('On now')
    expect(meetingWhen(strategyNow(), MEETING_DAY)).toBe('Today, 9:00 am')
    expect(meetingWhen(strategyNow(), DAY_BEFORE)).toBe('Tomorrow, 9:00 am')
    expect(meetingWhen(strategyNow(), EARLIER)).toBe('Tue 22 Dec, 9:00 am')
    expect(meetingTitle(strategyNow(), EARLIER)).toBe('Strategy meeting on Tue 22 Dec, 9:00 am')
  })

  it('names the year for a meeting in another year', () => {
    const january = strategyNow({ meeting_on: '2027-01-05', meeting_at: '2027-01-04T22:00:00Z' })
    expect(meetingWhen(january, EARLIER)).toBe('Tue 5 Jan 2027, 9:00 am')
  })

  it('knows tomorrow across a month and a year', () => {
    expect(nextDay('2026-12-21')).toBe('2026-12-22')
    expect(nextDay('2026-11-30')).toBe('2026-12-01')
    expect(nextDay('2026-12-31')).toBe('2027-01-01')
  })
})

describe('the other tiles and the menu', () => {
  it('says who is ready for the meeting, and what ready means', () => {
    expect(readiness(strategyNow(), DAY_BEFORE)).toEqual({
      title: 'Strategy meeting tomorrow, 9:00 am',
      figure: '12 of 18 ready',
      line: 'Ready means updated, or nothing new since the last update.',
    })
    expect(listReady(strategyNow({ projects: 0 }))).toBe('No key projects yet')
  })

  it('counts the updates to check for a screen reader', () => {
    expect(toCheckWords(1)).toBe('1 update to check')
    expect(toCheckWords(2)).toBe('2 updates to check')
  })
})

describe("Home's card (Part 7)", () => {
  it('says how many key projects are ready, or "None yet" before the list has one', () => {
    expect(keyProjectsReady(strategyNow())).toBe('12 of 18 ready')
    expect(keyProjectsReady(strategyNow({ projects: 0, ready: 0 }))).toBe('None yet')
  })

  it.each([
    [330_000_000, 'A$3.3M'],
    [85_000_000, 'A$850K'],
    [262_000_000, 'A$2.62M'],
    [0, 'A$0'],
  ])('writes this quarter’s total of %d cents as Key projects does: %s', (cents, words) => {
    expect(quarterMoney(cents)).toBe(words)
  })
})

describe("the phone Home's status line (choice 41)", () => {
  const line = (lead: string | null, strong: string | null, tail: string | null) => ({
    lead,
    strong,
    tail,
  })

  it('is Home’s sentence the day before, with my count in bold', () => {
    expect(nowStatus(strategyNow(), DAY_BEFORE)).toEqual(
      line('Your updates for tomorrow', '2 to check', null),
    )
    expect(nowStatus(strategyNow({ to_check: 0, mine_ready: 1 }), DAY_BEFORE)).toEqual(
      line('Your updates for tomorrow', '1 of 2 ready', null),
    )
  })

  it('says when the meeting is before how much of the list is ready, as the row has no card', () => {
    expect(nowStatus(strategyNow({ mine: 0, mine_ready: 0, to_check: 0 }), DAY_BEFORE)).toEqual(
      line('Tomorrow, 9:00 am', '12 of 18 ready', null),
    )
    expect(nowStatus(strategyNow({ phase: 'day' }), MEETING_DAY)).toEqual(
      line('Today, 9:00 am', '12 of 18 ready', null),
    )
    expect(nowStatus(strategyNow({ phase: 'day', meeting_open: true }), MEETING_DAY)).toEqual(
      line('On now', '12 of 18 ready', null),
    )
    expect(nowStatus(strategyNow({ phase: 'day', projects: 0, ready: 0 }), MEETING_DAY)).toEqual(
      line('Today, 9:00 am', null, 'No key projects yet'),
    )
  })

  it('says the minutes are ready after the meeting', () => {
    expect(nowStatus(strategyNow({ phase: 'after', minutes_to_send: true }), EARLIER)).toEqual(
      line(null, null, 'Minutes ready to send'),
    )
  })

  it('counts my actions the rest of the week, one and many, or says "Nothing new"', () => {
    const week = (count: number) =>
      nowStatus(strategyNow({ phase: 'otherwise', my_actions_this_week: count }), EARLIER)
    expect(week(3)).toEqual(line(null, '3 actions', 'are yours this week'))
    expect(week(1)).toEqual(line(null, '1 action', 'is yours this week'))
    expect(week(0)).toEqual(line(null, null, 'Nothing new'))
  })
})
