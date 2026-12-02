/**
 * The four status words of a dashboard number (PLAN-V30 "Decided in chat" 4), each with its word,
 * its icon and its colour, in one place. Every status shows its word and its icon, so colour is
 * never the only signal (DESIGN.md "Dashboards"). Amber (Ochre, the badge's `review` colours) is
 * only for Behind and Needs you, and those two have different icons and words. On track is Olive
 * with the circle and tick of Pass; Watch is Sand with the eye of the Watch result: the same word,
 * the same look.
 */
import { CircleCheck, ClockAlert, Eye, Hand, type LucideIcon } from 'lucide-react'
import type { BadgeVariant } from '@/components/badge-meta'
import type { DashStatus } from './types'

export interface StatusMeta {
  /** The word on screen: "Needs you". */
  label: string
  icon: LucideIcon
  /** The badge's colours: a dark step of the colour on a light tint of it. */
  variant: Extract<BadgeVariant, 'pass' | 'watch' | 'review'>
  /** The icon's colour where it stands without the badge (a tab): 3:1 or more on the glass. */
  iconClass: string
  /** True for Behind and Needs you, the only two in amber. */
  amber: boolean
}

export const STATUS_META: Readonly<Record<DashStatus, StatusMeta>> = {
  on_track: {
    label: 'On track',
    icon: CircleCheck,
    variant: 'pass',
    iconClass: 'text-pass',
    amber: false,
  },
  watch: { label: 'Watch', icon: Eye, variant: 'watch', iconClass: 'text-watch-ink', amber: false },
  behind: {
    label: 'Behind',
    icon: ClockAlert,
    variant: 'review',
    iconClass: 'text-review',
    amber: true,
  },
  needs_you: {
    label: 'Needs you',
    icon: Hand,
    variant: 'review',
    iconClass: 'text-review',
    amber: true,
  },
}

/** The statuses, the most urgent first. */
export const STATUS_ORDER: readonly DashStatus[] = ['needs_you', 'behind', 'watch', 'on_track']

export function isDashStatus(value: unknown): value is DashStatus {
  return typeof value === 'string' && Object.hasOwn(STATUS_META, value)
}

/** The word for a status, or null for none or a word this build doesn't know. */
export function statusLabel(value: unknown): string | null {
  return isDashStatus(value) ? STATUS_META[value].label : null
}
