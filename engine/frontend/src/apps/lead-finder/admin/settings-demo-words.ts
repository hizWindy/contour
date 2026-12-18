/**
 * Settings → Demo's words (PLAN-V39 "Words on screen", choices 10 to 12), apart from the screen so
 * a test can read them. The plan's own words are kept to the letter.
 */
import type { ApiProblem } from '@/api/client'
import { formatTime, TIME_ZONE } from '@/lib/format'

export const DEMO_GROUP = 'Demo'
/** Under the group's name: what a switch does, said once for all eight. */
export const DEMO_PURPOSE =
  'Pick what the demo shows. A switch saves at once. Off hides the project for everyone, and its samples stay.'

export const PROJECTS_LIST = 'Projects in the demo'
/** Beside each project (the plan's words). */
export const SHOW_IN_DEMO = 'Show in the demo'

export function shownWords(project: string): string {
  return `${project} shows in the demo.`
}

export function hiddenWords(project: string): string {
  return `${project} is hidden in the demo.`
}

export const RESET_SECTION = 'Reset the demo'
export const RESET_NOW = 'Reset now'
export const RESETTING = 'Resetting.'
/** The confirm (the plan's words): its title, then what it does. */
export const RESET_TITLE = 'Reset the demo?'
export const RESET_WORDS = 'Every sample goes back to how it started. People and switches stay.'
export const CANCEL = 'Cancel'
/** While the reset runs, for a screen reader and under the button. */
export const RESET_WORKING = 'Resetting the demo. This takes under a minute.'

/** The plan's line, for when the server's time can't be read. */
export const RESETS_NIGHTLY = 'The demo resets every night at 3:00 am.'

/** "03:00" as a person reads it: "3:00 am". Null for anything that isn't a time of day. */
export function clockWords(time: string): string | null {
  const found = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!found) return null
  const hour = Number(found[1])
  const minute = found[2] ?? '00'
  if (hour > 23 || Number(minute) > 59) return null
  const twelve = hour % 12 === 0 ? 12 : hour % 12
  return `${String(twelve)}:${minute} ${hour < 12 ? 'am' : 'pm'}`
}

/** The city of a time zone, like "Melbourne" from "Australia/Melbourne". */
function cityOf(zone: string): string | null {
  const city = zone.split('/').pop()?.replaceAll('_', ' ').trim()
  return city ? city : null
}

/**
 * "The demo resets every night at 3:00 am.", with the server's own time (`GET /demo`). Every time
 * on the site is Melbourne's (`TIME_ZONE`), and so is this one. Were the server's clock another
 * city's, the line says whose: "… at 3:00 am, Perth time." With no answer, or a time that can't be
 * read, the plan's own line.
 */
export function resetsWords(site: { resets_at: string; time_zone: string } | undefined): string {
  const clock = site ? clockWords(site.resets_at) : null
  if (!site || clock === null) return RESETS_NIGHTLY
  const city = site.time_zone === TIME_ZONE ? null : cityOf(site.time_zone)
  return `The demo resets every night at ${clock}${city ? `, ${city} time` : ''}.`
}

/** After a reset: "The demo was reset at 2:04 pm. Every sample is back to how it started." */
export function resetDoneWords(finishedAt: string): string {
  const at = new Date(finishedAt)
  const when = Number.isNaN(at.getTime()) ? '' : ` at ${formatTime(at)}`
  return `The demo was reset${when}. Every sample is back to how it started.`
}

/** A reset that couldn't finish, in the server's own words: the title, then what to do. */
export function resetFailedWords(problem: ApiProblem): { title: string; detail: string | null } {
  return { title: problem.title, detail: problem.detail }
}

/** One more sentence the server adds to a switch's words, like Companies' "Research and Deals go with it." */
export function noteOf(description: string | null | undefined): string | null {
  const after = description?.split('at once.')[1]?.trim()
  return after ? after : null
}
