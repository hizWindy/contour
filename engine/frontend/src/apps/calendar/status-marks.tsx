/**
 * How far a client meeting's pre-read and follow-up are, each as an icon and a word (PLAN-V41 T2-3):
 * Table's two columns, and its cards on a phone. On Board the list says the step, so a card there
 * has a mark only for what the list doesn't say. The words are `view-words.ts`'s, the same as in the
 * meeting's panel. The icons and inks are the ones Meetings has for a pre-read (`STATUS_LOOK`) and
 * every look has for a step (`STEPS`), so the same thing looks the same. What needs nothing has no
 * icon, so the eye goes to what does.
 */
import type { LucideIcon } from 'lucide-react'
import type { MeetingRangeItem, MeetingStep } from '@/api/hooks/meetings'
import { STATUS_LOOK } from '@/apps/companies/meetings/status-look'
import { cn } from '@/lib/utils'
import { STEPS } from './steps'
import {
  DRAFTING,
  FOLLOW_UP_WORDS,
  followUpWords,
  NO_PRE_READ_NEEDED,
  preReadWords,
} from './view-words'

function Mark({ icon: Icon, ink, children }: { icon?: LucideIcon; ink: string; children: string }) {
  return (
    // A box of its own, not one on a line of text: that sits 2px higher than the words beside it.
    <span className={cn('flex min-w-0 items-center gap-1.5', ink)}>
      {Icon ? <Icon aria-hidden="true" className="size-4 shrink-0" /> : null}
      <span className="min-w-0 break-words">{children}</span>
    </span>
  )
}

const QUIET = 'text-muted-foreground'

/** "Not started", "Drafting", "Ready", "Sent", or a quiet "None needed". */
export function PreReadMark({ item }: { item: MeetingRangeItem }) {
  const look =
    item.pre_read !== null
      ? STATUS_LOOK[item.pre_read.status]
      : item.step === 'to_prepare'
        ? STATUS_LOOK.needs
        : null
  return (
    <Mark icon={look?.icon} ink={look?.ink ?? QUIET}>
      {preReadWords(item)}
    </Mark>
  )
}

const FOLLOW_UP_INK: Readonly<Record<MeetingStep, string>> = {
  to_prepare: QUIET,
  ready: QUIET,
  needs_follow_up: 'text-foreground',
  done: 'text-pass-ink',
  no_notes: QUIET,
  cancelled: QUIET,
}

/** "Notes not sent yet", with the mark Meetings has for it. */
function NotSent() {
  const { icon, ink } = STATUS_LOOK.not_sent
  return (
    <Mark icon={icon} ink={ink}>
      {FOLLOW_UP_WORDS.not_sent}
    </Mark>
  )
}

/** "Not yet" before it, then its step: "Needs follow-up", "Done, notes logged", "No notes". */
export function FollowUpMark({ item }: { item: MeetingRangeItem }) {
  if (item.follow_up === 'not_sent') return <NotSent />
  const ahead = item.step === 'to_prepare' || item.step === 'ready'
  return (
    <Mark icon={ahead ? undefined : STEPS[item.step].icon} ink={FOLLOW_UP_INK[item.step]}>
      {followUpWords(item)}
    </Mark>
  )
}

/**
 * On Board's card, for what its list doesn't say: "Drafting", "Draft failed", "Notes not sent yet",
 * or "No pre-read needed" for a ready one that has none to open.
 */
export function CardMark({ item, drafting }: { item: MeetingRangeItem; drafting: boolean }) {
  if (drafting) {
    const { icon, ink } = STATUS_LOOK.drafting
    return (
      <Mark icon={icon} ink={ink}>
        {DRAFTING}
      </Mark>
    )
  }
  if (item.follow_up === 'not_sent') return <NotSent />
  if (item.pre_read?.status === 'failed') return <PreReadMark item={item} />
  return item.step === 'ready' && item.pre_read === null ? (
    <Mark ink={QUIET}>{NO_PRE_READ_NEEDED}</Mark>
  ) : null
}
