/**
 * The People tab's rules, with no screen (`people.tsx` and `people-extras.tsx` are the screens):
 * the "Fill in from HubSpot" switch, how long an account lasts and what Copy sign-in details
 * copies (7 Dec 2026), and what the Access column says (PLAN-V35 T1-2).
 */
import { useState } from 'react'
import type { Person } from '@/api/hooks'
import {
  ALL_FEATURES,
  FEATURE_GROUPS,
  appsToFeatures,
  type Feature,
  type FeatureGroup,
  type FeatureItem,
} from '@/auth/can'
import { formatDate } from '@/lib/format'

/** The most days an account can last, as the server allows (10 years). */
export const MAX_DAYS = 3650

// --- Fill in from HubSpot -----------------------------------------------------------------------

const FILL_KEY = 'contour.people.fill-from-hubspot'

function readFill(): boolean {
  try {
    return window.localStorage.getItem(FILL_KEY) !== 'off'
  } catch {
    return true
  }
}

/** The switch's state, remembered on this browser. On until someone turns it off. */
export function useFillFromHubSpot(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readFill)
  const change = (next: boolean): void => {
    setOn(next)
    try {
      window.localStorage.setItem(FILL_KEY, next ? 'on' : 'off')
    } catch {
      // A browser that keeps nothing still works: the switch lasts while the page is open.
    }
  }
  return [on, change]
}

// --- Account lasts ------------------------------------------------------------------------------

export type DaysChoice = 'none' | '7' | '30' | '90' | '365' | 'other'

export const DAY_CHOICES: readonly { value: DaysChoice; label: string }[] = [
  { value: 'none', label: 'No end' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
  { value: 'other', label: 'Other number of days' },
]

/** The days a choice means: null for no end, undefined for "Other" with a wrong number. */
export function daysOf(choice: DaysChoice, other: string): number | null | undefined {
  if (choice === 'none') return null
  if (choice !== 'other') return Number(choice)
  const days = Number(other.trim())
  return Number.isInteger(days) && days >= 1 && days <= MAX_DAYS ? days : undefined
}

/** "Ends 14 Dec 2026", "Ended 1 Dec 2026", or "No end". */
export function endsWords(expiresAt: string | null | undefined, now: number = Date.now()): string {
  if (!expiresAt) return 'No end'
  const word = new Date(expiresAt).getTime() <= now ? 'Ended' : 'Ends'
  return `${word} ${formatDate(expiresAt)}`
}

/** Whether the account's days are up. */
export function hasEnded(person: Pick<Person, 'expires_at'>, now: number = Date.now()): boolean {
  return Boolean(person.expires_at && new Date(person.expires_at).getTime() <= now)
}

// --- Copy sign-in details -------------------------------------------------------------------------

/** A password with who signs in with it: their username, or their email without one. */
export interface SignIn {
  name: string
  login: string
  password: string
}

/** What "Copy sign-in details" copies. The address is the site this admin is on (choice 7). */
export function signInDetails({ login, password }: SignIn): string {
  return [
    `Contour HQ: ${window.location.origin}`,
    `Username: ${login}`,
    `Password: ${password}`,
  ].join('\n')
}

// --- The Access column ---------------------------------------------------------------------------

/** The ticks a person has: every one for an Admin, else their own (an old account's projects). */
export function personFeatures(person: Pick<Person, 'role' | 'features' | 'apps'>): Feature[] {
  if (person.role === 'platform_admin' || person.role === 'admin') {
    return [...ALL_FEATURES]
  }
  const features = person.features ?? []
  if (features.length > 0) {
    return ALL_FEATURES.filter((feature) => features.includes(feature))
  }
  if (person.apps.length > 0) {
    return appsToFeatures(person.apps)
  }
  return []
}

/**
 * A tick's name in the list. A tick named like another project gets its own project after it, so
 * Reporting's "Ops" report reads "Ops in Reporting" and is never taken for the Ops project
 * (PLAN-V35 T1-2, TBC at Al-khair's look).
 */
function nameInList(group: FeatureGroup, item: FeatureItem): string {
  const clash = FEATURE_GROUPS.some((other) => other.id !== group.id && other.label === item.label)
  return clash ? `${item.label} in ${group.label}` : item.label
}

/**
 * What a person can use, in plain words, in the menu's order. A project with every tick on is
 * named by its project, like "Finance"; else its ticks are named. Since 20 Dec 2026 the People list
 * says `accessShort` instead, and the words are one click away in "View access".
 */
export function accessOf(person: Pick<Person, 'role' | 'features' | 'apps'>): string {
  if (person.role === 'platform_admin' || person.role === 'admin') return 'Everything'
  const enabled = new Set(personFeatures(person))
  if (enabled.size === 0) return 'None yet'
  if (enabled.size === ALL_FEATURES.length) return 'Everything'
  const parts: string[] = []
  for (const group of FEATURE_GROUPS) {
    const picked = group.features.filter((item) => enabled.has(item.key))
    if (picked.length === group.features.length) {
      parts.push(group.label)
    } else {
      parts.push(...picked.map((item) => nameInList(group, item)))
    }
  }
  return parts.join(', ')
}

/**
 * The People list's short Access (20 Dec 2026, Al-khair's ask, waiting for his look): "Everything",
 * "None yet", or how many ticks are on, like "5 of 23 ticks". "View access" lists them.
 */
export function accessShort(person: Pick<Person, 'role' | 'features' | 'apps'>): string {
  const on = personFeatures(person).length
  if (on === ALL_FEATURES.length) return 'Everything'
  if (on === 0) return 'None yet'
  return `${String(on)} of ${String(ALL_FEATURES.length)} ticks`
}

/** "View access"'s line under its title: who decides the ticks, and how many are on. */
export function accessLine(
  person: Pick<Person, 'role' | 'features' | 'apps'>,
  self: boolean,
): string {
  if (person.role === 'platform_admin') {
    return self
      ? 'You are the Platform admin, so you have every tick.'
      : 'The Platform admin has every tick.'
  }
  if (person.role === 'admin') return 'An Admin has every tick.'
  const on = personFeatures(person).length
  if (on === ALL_FEATURES.length) return 'Every tick is on.'
  if (on === 0) return 'No ticks are on yet.'
  return `${String(on)} of ${String(ALL_FEATURES.length)} ticks are on.`
}
