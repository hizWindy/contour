/**
 * The Companies page's marks (PLAN-V10, "The design and motion bar"). Colour only where something
 * needs attention, and every status has an icon and words:
 *
 * - Ochre: a lease ending within 24 months, or no talk in 6 months (or none on record).
 * - A deal is a plain outline badge with an icon. Colour is saved for results.
 * - "New sign" (PLAN-V36 choice 9) is an outline badge too, by the company's name.
 *
 * Dates are calendar dates from HubSpot (YYYY-MM-DD), compared with today in Melbourne.
 */
import {
  Activity,
  ArrowDown,
  BadgeCheck,
  CircleDashed,
  CalendarClock,
  CalendarDays,
  CircleDot,
  CircleSlash,
  CircleX,
  Handshake,
  History,
  Minus,
  MessageSquare,
  Newspaper,
  type LucideIcon,
} from 'lucide-react'
import type { CompanyDeal, CompanySign, DealState } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDate, melbourneDate } from '@/lib/format'
import { agoWords, leaseSoon, talkStale, untilWords } from './dates'
import { cn } from '@/lib/utils'
import { NEW_SIGN, TO_ITS_DEALS } from './words'

/**
 * A date with its words under it, and an Ochre icon when it needs attention. `stacked` puts the
 * words on a second line (table cells); otherwise they follow the date.
 */
function DateMark({
  date,
  words,
  attention,
  attentionWords,
  icon: Icon,
  quietIcon: QuietIcon,
  stacked,
  className,
}: {
  date: string
  words: string
  attention: boolean
  /** What the Ochre mark means, for a screen reader and the tooltip. */
  attentionWords: string
  icon: LucideIcon
  quietIcon: LucideIcon
  stacked: boolean
  className?: string
}) {
  const Mark = attention ? Icon : QuietIcon
  return (
    <span className={cn('inline-flex items-start gap-1.5', className)}>
      <Mark
        aria-hidden="true"
        className={cn(
          'mt-0.5 size-4 shrink-0',
          attention ? 'text-review' : 'text-muted-foreground',
        )}
      />
      <span className={cn('flex min-w-0', stacked ? 'flex-col' : 'flex-wrap gap-x-1.5')}>
        <span className="tabular-nums">{formatDate(date)}</span>
        <span className="text-caption text-muted-foreground">
          {words}
          {attention ? <span className="sr-only">. {attentionWords}</span> : null}
        </span>
      </span>
    </span>
  )
}

export function LeaseEnd({
  date,
  stacked = true,
  today = melbourneDate(),
  className,
}: {
  date: string | null | undefined
  stacked?: boolean
  today?: string
  className?: string
}) {
  if (!date) {
    return <span className={cn('text-muted-foreground', className)}>None on record</span>
  }
  return (
    <DateMark
      date={date}
      words={untilWords(date, today)}
      attention={leaseSoon(date, today)}
      attentionWords="Ends within 24 months"
      icon={CalendarClock}
      quietIcon={CalendarDays}
      stacked={stacked}
      className={className}
    />
  )
}

export function LastTalk({
  date,
  stacked = true,
  today = melbourneDate(),
  className,
}: {
  date: string | null | undefined
  stacked?: boolean
  today?: string
  className?: string
}) {
  if (!date) {
    return (
      <span className={cn('inline-flex items-start gap-1.5', className)}>
        <History aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-review" />
        <span className="text-muted-foreground">None on record</span>
      </span>
    )
  }
  return (
    <DateMark
      date={date}
      words={agoWords(date, today)}
      attention={talkStale(date, today)}
      attentionWords="No talk in 6 months"
      icon={History}
      quietIcon={MessageSquare}
      stacked={stacked}
      className={className}
    />
  )
}

/**
 * A company's last activity on the list (PLAN-V18 T2-6): the newest call, email, meeting or note,
 * as HubSpot counts it, with how long ago. Ochre when there has been none in 6 months, or none on
 * record, as the last talk is.
 */
export function LastActivity({
  date,
  stacked = true,
  today = melbourneDate(),
  className,
}: {
  date: string | null | undefined
  stacked?: boolean
  today?: string
  className?: string
}) {
  if (!date) {
    return (
      <span className={cn('inline-flex items-start gap-1.5', className)}>
        <History aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-review" />
        <span className="text-muted-foreground">None on record</span>
      </span>
    )
  }
  return (
    <DateMark
      date={date}
      words={agoWords(date, today)}
      attention={talkStale(date, today)}
      attentionWords="No activity in 6 months"
      icon={History}
      quietIcon={Activity}
      stacked={stacked}
      className={className}
    />
  )
}

const DEAL_MARKS: Record<DealState, { label: string; icon: LucideIcon }> = {
  open: { label: 'Open deal', icon: Handshake },
  customer: { label: 'Customer', icon: BadgeCheck },
  none: { label: 'No deal', icon: Minus },
}

/** A company's deal on the list: an open deal, a customer, or none. */
export function DealMark({ deal, className }: { deal: DealState; className?: string }) {
  const { label, icon: Icon } = DEAL_MARKS[deal]
  if (deal === 'none') {
    return (
      <span
        data-deal={deal}
        className={cn('inline-flex items-center gap-1 text-muted-foreground', className)}
      >
        <Icon aria-hidden="true" className="size-3.5" />
        {label}
      </span>
    )
  }
  return (
    <Badge variant="outline" data-deal={deal} className={className}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  )
}

/**
 * An open deal, as a link down to the company's deals (PLAN-V40 T4-5): the Deal box on a company's
 * record. The plain mark there looked like a button and did nothing. It keeps the mark's look,
 * with an arrow that says where it goes, and its hit area is the whole box around it (the nearest
 * `relative` box), so a finger has more than 44px. It adds no step to the browser's history: Back
 * still leaves the page, or closes the dialog, in one press.
 */
export function DealJump({
  href,
  onJump,
  className,
}: {
  /** The part it jumps to, as an address inside the page: "#company-deals". */
  href: string
  /** Moves the page and the focus there. `from` is the link. */
  onJump: (from: HTMLElement) => void
  className?: string
}) {
  const { label, icon: Icon } = DEAL_MARKS.open
  return (
    <Badge
      asChild
      variant="outline"
      data-deal="open"
      className={cn('after:absolute after:inset-0 hover:bg-muted', className)}
    >
      <a
        href={href}
        data-slot="deal-jump"
        // The words on screen, then where it goes: "Open deal. Go to its deals".
        aria-label={`${label}. ${TO_ITS_DEALS}`}
        onClick={(event) => {
          event.preventDefault()
          onJump(event.currentTarget)
        }}
      >
        <Icon aria-hidden="true" />
        {label}
        <ArrowDown aria-hidden="true" className="text-muted-foreground" />
      </a>
    </Badge>
  )
}

const STAGE_MARKS: Record<CompanyDeal['state'], { label: string; icon: LucideIcon }> = {
  open: { label: 'Open', icon: CircleDot },
  won: { label: 'Won', icon: BadgeCheck },
  lost: { label: 'Lost', icon: CircleX },
  dissolved: { label: 'Dissolved', icon: CircleSlash },
}

/** One deal's state on the panel: open, won, lost or dissolved. */
export function StageMark({ state }: { state: CompanyDeal['state'] }) {
  const { label, icon: Icon } = STAGE_MARKS[state]
  return (
    <Badge variant={state === 'open' || state === 'won' ? 'outline' : 'drop'} data-stage={state}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  )
}

/** The quiet mark for a lead the Lead Finder found that HubSpot doesn't have yet. */
export function NotInHubSpot() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex w-fit shrink-0 items-center gap-1 text-caption whitespace-nowrap text-muted-foreground">
          <CircleDashed aria-hidden="true" className="size-3.5" />
          Not in HubSpot yet
        </span>
      </TooltipTrigger>
      <TooltipContent>
        A good lead from the Lead Finder. It reaches HubSpot once sent.
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * "New sign" (PLAN-V36 choice 9): fresh news on a HubSpot company the Lead Finder left out because
 * HubSpot has it. The tooltip says what the news said, and when; the company's panel has its link.
 */
export function NewSignMark({ sign }: { sign: CompanySign }) {
  const when = sign.date ? ` (${formatDate(sign.date)})` : ''
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" data-slot="new-sign">
          <Newspaper aria-hidden="true" />
          {NEW_SIGN}
          <span className="sr-only">
            : {sign.text}
            {when}
          </span>
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        {sign.text}
        {when}
      </TooltipContent>
    </Tooltip>
  )
}
