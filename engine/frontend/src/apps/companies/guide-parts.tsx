/**
 * Small parts of the call script on the prep card (PLAN-V10 F1): a line's "why" (its icon and
 * where it comes from), and one plain source line for a part of the script (PLAN-V32 T1-3).
 */
import {
  BadgeCheck,
  Building2,
  CalendarClock,
  Globe,
  Handshake,
  History,
  ListChecks,
  Newspaper,
  PhoneCall,
  Target,
  Telescope,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useContext } from 'react'
import { SourceLine } from '@/components/sources'
import { cn } from '@/lib/utils'
import { citedOf, SourcesContext, type Cites } from './guide-sources'
import type { GuideIcon, GuideLine } from './playbook'

const GUIDE_ICONS: Record<GuideIcon, LucideIcon> = {
  call: PhoneCall,
  customer: BadgeCheck,
  deal: Handshake,
  lead: Target,
  lease: CalendarClock,
  news: Newspaper,
  office: Building2,
  people: Users,
  quiet: History,
  report: Telescope,
  staff: TrendingUp,
  standard: ListChecks,
  web: Globe,
}

/** The icon for what a line is about, like a calendar for a lease. */
export function GuideIconMark({ icon, className }: { icon: GuideIcon; className?: string }) {
  const Icon = GUIDE_ICONS[icon]
  return <Icon aria-hidden="true" className={className} />
}

/**
 * Where a part of the script came from, in one plain line (PLAN-V32 T1-3, choice 7): every source
 * its lines cite, each once, like "From HubSpot and 2 calls". One line for the part, not one under
 * each sentence (TBC at the look). Call prep's lines only: the free script and a person's own
 * lines cite nothing, so they have none. `dates` false where the text around it says the date.
 */
export function PartSources({
  lines,
  today,
  dates,
  className,
}: {
  lines: readonly (Cites | null | undefined)[]
  /** Today in Melbourne (`YYYY-MM-DD`), where the page knows it. */
  today?: string
  dates?: boolean
  className?: string
}) {
  const sources = useContext(SourcesContext)
  return (
    <SourceLine
      sources={citedOf(lines, sources)}
      today={today}
      dates={dates}
      className={className}
    />
  )
}

/** Why a line is there: its icon and where it comes from, under it. */
export function GuideWhy({ line, className }: { line: GuideLine; className?: string }) {
  if (!line.why) return null
  const Icon = GUIDE_ICONS[line.icon]
  return (
    <p
      className={cn(
        'flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground',
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{line.why}</span>
    </p>
  )
}
