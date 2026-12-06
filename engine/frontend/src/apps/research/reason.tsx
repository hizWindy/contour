/**
 * The parts of a pick that Research's My accounts and Today's "Worth a call this month" share
 * (PLAN-V29 T4-2): why a company is worth a call, and the "Jump on this now" badge.
 *
 * - **A reason** is the server's words, with an icon for its kind (a lease end, a sign in the
 *   company's research report, growth, a new top leader, a merger, office news), then where it came
 *   from, its day and its page. The icon only repeats the words, so a screen reader skips it.
 * - **Its page** may be a page of this app, a report's sign with no page of its own
 *   (`/research/<id>`): it opens here. Any other link is a web page, and goes through `SourceLink`
 *   (http and https only, a new tab, its host shown). When the source is that site already, like
 *   "news.example.com", the link alone says it, so the site isn't named twice. A source with no
 *   page for each company, like Core Signal (PLAN-V30), links nowhere: its name says it once.
 * - **"Jump on this now"** is a plain outline badge with an icon and its words: the result colours
 *   stay with results (DESIGN.md "Results and labels"; TBC at Al-khair's look).
 */
import {
  Building2,
  CalendarClock,
  Merge,
  Telescope,
  TrendingUp,
  UserCheck,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { AccountReason, AccountReasonKind } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { Badge } from '@/components/ui/badge'
import { formatDate } from '@/lib/format'
import { hostOf, namedSource } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { JUMP_NOW } from './account-words'
import { OPEN_REPORT } from './link-words'

export const REASON_ICONS: Readonly<Record<AccountReasonKind, LucideIcon>> = {
  lease_end: CalendarClock,
  report_sign: Telescope,
  growth: TrendingUp,
  leader: UserCheck,
  merger: Merge,
  office: Building2,
}

/** A page of this app: a research report, which opens here. */
const IN_APP = /^\/research\/[0-9a-fA-F-]{36}$/

/** The reason's link: its report here, or its web page in a new tab. Nothing without one. */
function ReasonLink({ url }: { url: string | null }) {
  if (!url) return null
  if (IN_APP.test(url)) {
    return (
      <Link to={url} className="rounded-sm text-link underline-offset-4 hover:underline">
        {OPEN_REPORT}
      </Link>
    )
  }
  return <SourceLink href={url} />
}

/** True when the source is only the name of the site its link shows. */
function sourceIsHost(source: string, url: string | null): boolean {
  const host = url && !IN_APP.test(url) ? hostOf(url) : null
  return (
    host !== null &&
    source
      .trim()
      .toLowerCase()
      .replace(/^www\./, '') === host.toLowerCase()
  )
}

/**
 * Where a reason came from, when, and its page, in quiet words: "Core Signal · 12 Nov 2026". Under
 * the reason's words here, and under its tag on Today's "Worth a call this month" (PLAN-V33 T4-3).
 */
export function ReasonWhere({ reason, className }: { reason: AccountReason; className?: string }) {
  // A source's home page, like Core Signal's, is no page about the company: its name, once.
  const named = namedSource(reason.url)
  const url = named === null ? reason.url : null
  const source = reason.source.trim() || named || ''
  const parts: { key: string; part: ReactNode }[] = []
  if (source && !sourceIsHost(source, url)) parts.push({ key: 'source', part: source })
  if (reason.day) parts.push({ key: 'day', part: formatDate(reason.day) })
  if (url) parts.push({ key: 'link', part: <ReasonLink url={url} /> })
  return (
    <span
      className={cn(
        'flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-muted-foreground',
        className,
      )}
    >
      {parts.map(({ key, part }, index) => (
        <Fragment key={key}>
          {index > 0 ? <span aria-hidden="true">·</span> : null}
          <span className="min-w-0">{part}</span>
        </Fragment>
      ))}
    </span>
  )
}

/** One reason: its words, then where, when and its page, in quiet words under it. */
export function ReasonLine({ reason, className }: { reason: AccountReason; className?: string }) {
  const Icon = REASON_ICONS[reason.kind]
  return (
    <div className={cn('flex min-w-0 items-start gap-2', className)}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-pretty text-foreground">{reason.text}</span>
        <ReasonWhere reason={reason} />
      </div>
    </div>
  )
}

/** "Jump on this now": its icon and its words, never colour alone. */
export function JumpBadge({ className }: { className?: string }) {
  return (
    <Badge variant="outline" data-slot="jump" className={className}>
      <Zap aria-hidden="true" />
      {JUMP_NOW}
    </Badge>
  )
}
