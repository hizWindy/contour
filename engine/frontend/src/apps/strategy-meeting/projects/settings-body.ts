/**
 * What Meeting settings sends, and whom it offers (PLAN-V38 choice 6). Plain data, no screen, so
 * each rule is tested on its own (`settings-body.test.ts`).
 *
 * - **Every field is sent each time:** the route saves them all, or none.
 * - **Every two weeks** offers the next two days on the meeting's day. On the same day as saved,
 *   every two weeks already, the first is the next meeting as it stands, and keeping it sends no
 *   day, so the weeks stay as they are.
 * - **Who also gets the minutes** is picked from the people on the key projects with an account.
 */
import type {
  StrategyMeetingSettings,
  StrategyMeetingSettingsSave,
  StrategyProjects,
} from '@/api/hooks/strategy-projects'
import { allProjects } from './model'

export type Day = StrategyMeetingSettings['day']
export type Every = StrategyMeetingSettings['every']

export interface Person {
  id: string
  name: string
}

const WEEKDAY: Record<Day, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
}

/** `day` (YYYY-MM-DD) plus some days. */
function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number)
  if (year === undefined || month === undefined || date === undefined) return day
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10)
}

function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay()
}

/** The first `day` on or after `from`. */
function firstOn(day: Day, from: string): string {
  const gap = (WEEKDAY[day] - weekdayOf(from) + 7) % 7
  return addDays(from, gap)
}

/**
 * The two days the next meeting may be, every two weeks: the next two on the meeting's day. On the
 * same day as saved, every two weeks already, the first is the next meeting as it stands, so
 * keeping it keeps the weeks.
 */
export function firstMeetingChoices(
  saved: StrategyMeetingSettings,
  day: Day,
  today: string,
): string[] {
  const first =
    saved.every === 'every_two_weeks' && saved.day === day
      ? saved.next_meeting_on
      : firstOn(day, today)
  return [first, addDays(first, 7)]
}

/** What Save sends: every field, each time. */
export function settingsBody(
  saved: StrategyMeetingSettings,
  picked: {
    day: Day
    time: string
    every: Every
    firstOn: string
    remind: boolean
    people: readonly Person[]
  },
): StrategyMeetingSettingsSave {
  const kept =
    saved.every === 'every_two_weeks' &&
    saved.day === picked.day &&
    picked.firstOn === saved.next_meeting_on
  return {
    day: picked.day,
    time: picked.time,
    every: picked.every,
    first_meeting_on: picked.every === 'every_two_weeks' && !kept ? picked.firstOn : null,
    remind: picked.remind,
    minutes_to: picked.people.map((person) => person.id),
  }
}

/** The people on the key projects who have an account: each rep and each action's owner. */
export function peopleOnList(list: StrategyProjects | undefined): Person[] {
  const found = new Map<string, string>()
  for (const project of list ? allProjects(list) : []) {
    for (const rep of [project.bd_rep, project.cr_rep, project.next_action?.owner]) {
      if (rep?.account_id) found.set(rep.account_id, rep.name)
    }
  }
  return [...found].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
}
