/**
 * What Meeting settings sends, and whom it offers (PLAN-V38 choice 6): every field each time, the
 * next meeting only when the two weeks start again, and the people on the key projects.
 */
import { describe, expect, it } from 'vitest'
import { keyProjects, LIST_TODAY, meetingSettings } from './fixtures'
import { firstMeetingChoices, peopleOnList, settingsBody } from './settings-body'

describe('the next meeting, every two weeks', () => {
  it("offers the next two days on the meeting's day", () => {
    // Monday 21 Dec: the next Tuesdays, then the next Thursdays.
    expect(firstMeetingChoices(meetingSettings(), 'tuesday', LIST_TODAY)).toEqual([
      '2026-12-22',
      '2026-12-29',
    ])
    expect(firstMeetingChoices(meetingSettings(), 'thursday', LIST_TODAY)).toEqual([
      '2026-12-24',
      '2026-12-31',
    ])
    // Today is a Monday: today's meeting is the first.
    expect(firstMeetingChoices(meetingSettings(), 'monday', LIST_TODAY)).toEqual([
      '2026-12-21',
      '2026-12-28',
    ])
  })

  it('starts from the next meeting as it stands, every two weeks already', () => {
    const saved = meetingSettings({ every: 'every_two_weeks', next_meeting_on: '2026-12-29' })
    expect(firstMeetingChoices(saved, 'tuesday', LIST_TODAY)).toEqual(['2026-12-29', '2027-01-05'])
    // Another day starts the weeks again.
    expect(firstMeetingChoices(saved, 'wednesday', LIST_TODAY)).toEqual([
      '2026-12-23',
      '2026-12-30',
    ])
  })
})

describe('what Save sends', () => {
  const people = [
    { id: 'a0000000-0000-4000-8000-000000000004', name: 'Kim Sample' },
    { id: 'a0000000-0000-4000-8000-000000000002', name: 'Sam Sample' },
  ]

  it('sends every field, and no next meeting while weekly', () => {
    expect(
      settingsBody(meetingSettings(), {
        day: 'wednesday',
        time: '10:30',
        every: 'weekly',
        firstOn: '2026-12-23',
        remind: false,
        people,
      }),
    ).toEqual({
      day: 'wednesday',
      time: '10:30',
      every: 'weekly',
      first_meeting_on: null,
      remind: false,
      minutes_to: people.map((person) => person.id),
    })
  })

  it('sends the next meeting when the two weeks start, and none when they are kept', () => {
    const weekly = meetingSettings()
    expect(
      settingsBody(weekly, {
        day: 'tuesday',
        time: '09:00',
        every: 'every_two_weeks',
        firstOn: '2026-12-29',
        remind: true,
        people: [],
      }).first_meeting_on,
    ).toBe('2026-12-29')

    const fortnightly = meetingSettings({ every: 'every_two_weeks', next_meeting_on: '2026-12-29' })
    const keep = {
      day: 'tuesday' as const,
      time: '09:00',
      every: 'every_two_weeks' as const,
      remind: true,
      people: [],
    }
    expect(
      settingsBody(fortnightly, { ...keep, firstOn: '2026-12-29' }).first_meeting_on,
    ).toBeNull()
    expect(settingsBody(fortnightly, { ...keep, firstOn: '2027-01-05' }).first_meeting_on).toBe(
      '2027-01-05',
    )
  })
})

describe('who may get the minutes', () => {
  it('offers each person on the key projects with an account, once, by name', () => {
    expect(peopleOnList(keyProjects()).map((person) => person.name)).toEqual([
      'Alex Sample',
      'Jo Sample',
      'Kim Sample',
      'Sam Sample',
    ])
    expect(peopleOnList(undefined)).toEqual([])
  })
})
