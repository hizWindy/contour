/**
 * Admin's Core Signal credits (PLAN-V30 T1-2, choice 12): this month's credits against the month's
 * budget, what each kind of call used, and the level. On the Health tab, under Systems, right below
 * the Core Signal row that says the same level as its state: the row says whether it works, this
 * card says where the credits went. For the Platform admin only (`GET /coresignal/usage`), so it
 * isn't asked for or shown to anyone else, and an older backend without the route shows nothing.
 *
 * - **The meter**, like a run's cost against its cap (`CostMeter`): the muted ink while there is
 *   room, Ochre from 80% of the budget, Terracotta once paid reads stop. Each has its words and an
 *   icon under it (the Health tab's own: a circle for "look soon", a triangle for a problem), so
 *   colour is never the only signal.
 * - **By purpose:** research, trigger, monthly tracking, checks and change alerts, with their calls
 *   and credits, and the total. With no calls this month, one quiet line instead.
 * - **Under it:** the monthly tracking against its share of the month (PLAN-V30 T2-3, the share
 *   from the Settings page), Core Signal's own count of the account's credits, the month's last
 *   error, and the months before.
 * - **While Core Signal is off** and nothing was ever used, one line says so.
 */
import { useQuery } from '@tanstack/react-query'
import { CircleAlert, TriangleAlert } from 'lucide-react'
import { isMissing } from '@/api/client'
import { useCoreSignalUsage } from '@/api/hooks/coresignal'
import { settingsQueryOptions } from '@/api/hooks/settings'
import type { CoreSignalUsage } from '@/api/types'
import { useIsPlatformAdmin } from '@/auth/can'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatNumber, pluralise } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  PURPOSES,
  USAGE_ABOUT,
  USAGE_FAILED,
  USAGE_LOADING,
  USAGE_NONE,
  USAGE_OFF,
  USAGE_TITLE,
  anyUse,
  balanceWords,
  earlierWords,
  lastErrorWords,
  levelWords,
  trackingWords,
  usedWords,
  type UsageTone,
} from './coresignal-words'

const FILL: Record<UsageTone, string> = {
  ok: 'bg-muted-foreground',
  amber: 'bg-review',
  stopped: 'bg-destructive',
}

const TONE_TEXT: Record<UsageTone, string> = {
  ok: 'text-muted-foreground',
  amber: 'font-semibold text-review-ink',
  stopped: 'font-semibold text-destructive-ink',
}

function Meter({ usage }: { usage: CoreSignalUsage }) {
  const level = levelWords(usage)
  const shown =
    usage.budget > 0 ? Math.min(100, Math.max(0, (usage.used / usage.budget) * 100)) : 100
  const Icon = level.tone === 'stopped' ? TriangleAlert : CircleAlert
  return (
    <div data-slot="coresignal-meter" data-level={level.tone} className="flex flex-col gap-2">
      <p className="text-body">
        <span className="font-semibold">{formatNumber(usage.used)}</span> of{' '}
        {pluralise(usage.budget, 'credit')} used.
      </p>
      <div
        role="meter"
        aria-label="Credits used against the month's budget"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={`${usedWords(usage)} ${level.text}`}
        className="h-2 w-full overflow-hidden rounded-xs bg-muted"
      >
        <div className={cn('h-full', FILL[level.tone])} style={{ width: `${String(shown)}%` }} />
      </div>
      <p className={cn('flex items-start gap-1.5 text-ui text-pretty', TONE_TEXT[level.tone])}>
        {level.tone === 'ok' ? null : (
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        )}
        <span>{level.text}</span>
      </p>
    </div>
  )
}

function ByPurpose({ usage }: { usage: CoreSignalUsage }) {
  const month = usage.months[0]
  if (!month || month.calls === 0) {
    return <p className="text-ui text-muted-foreground">{USAGE_NONE}</p>
  }
  return (
    <Table compact aria-label="Calls and credits this month, by purpose">
      <TableHeader>
        <TableRow>
          <TableHead>Purpose</TableHead>
          <TableHead className="text-right">Calls</TableHead>
          <TableHead className="text-right">Credits</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {month.by_purpose.map((row) => (
          <TableRow key={row.purpose}>
            <TableCell className="whitespace-normal">
              <span className="flex flex-col">
                <span>{PURPOSES[row.purpose].label}</span>
                <span className="text-caption text-muted-foreground">
                  {PURPOSES[row.purpose].meaning}
                </span>
              </span>
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(row.calls)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(row.credits)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell className="font-semibold">In all</TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {formatNumber(month.calls)}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {formatNumber(month.credits)}
          </TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}

function Notes({ usage, share }: { usage: CoreSignalUsage; share: number | null }) {
  const lines = [
    trackingWords(usage, share),
    balanceWords(usage),
    lastErrorWords(usage),
    earlierWords(usage),
  ].filter((line): line is string => line !== null)
  if (lines.length === 0) {
    return null
  }
  return (
    <ul aria-label="More about Core Signal's credits" className="flex flex-col gap-1">
      {lines.map((line) => (
        <li key={line} className="text-caption text-pretty text-muted-foreground">
          {line}
        </li>
      ))}
    </ul>
  )
}

/**
 * The card's shape while it loads, still and grey after 200 ms: the meter and its lines, the five
 * purposes and the total, and the notes. While Core Signal is off, the title and one line.
 */
function UsagePending({ off }: { off: boolean }) {
  return (
    <Pending label={USAGE_LOADING}>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-4 w-full max-w-md" />
        </CardHeader>
        {off ? null : (
          <CardContent className="flex max-w-2xl flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-64" />
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-4 w-72" />
            </div>
            <div className="flex flex-col gap-2">
              {Array.from({ length: 7 }, (_, index) => (
                <Skeleton key={index} className="h-11 w-full" />
              ))}
            </div>
            <SkeletonLines count={3} />
          </CardContent>
        )}
      </Card>
    </Pending>
  )
}

export interface CoreSignalUsageCardProps {
  /** The Health row says Core Signal is off. With nothing ever used, the card is one line. */
  off: boolean
}

/** The tracking's share of the month (PLAN-V30 T2-3), from the Settings page's own answer. */
function useTrackingShare(enabled: boolean): number | null {
  const settings = useQuery({ ...settingsQueryOptions(), enabled })
  const field = settings.data?.fields.find((item) => item.key === 'coresignal_tracking_share')
  const value = field ? Number(field.value) : Number.NaN
  return Number.isFinite(value) ? value : null
}

export function CoreSignalUsageCard({ off }: CoreSignalUsageCardProps) {
  const platformAdmin = useIsPlatformAdmin()
  const usage = useCoreSignalUsage(platformAdmin)
  const share = useTrackingShare(platformAdmin)
  if (!platformAdmin || (usage.error && isMissing(usage.error))) {
    return null
  }
  if (usage.error && !usage.data) {
    return <ErrorState error={usage.error} context={USAGE_FAILED} />
  }
  if (!usage.data) {
    return <UsagePending off={off} />
  }
  const data = usage.data
  const quiet = off && !anyUse(data)
  return (
    <Card id="coresignal-usage" data-slot="coresignal-usage">
      <CardHeader>
        <CardTitle className="text-section font-semibold">{USAGE_TITLE}</CardTitle>
        <CardDescription>{quiet ? USAGE_OFF : USAGE_ABOUT}</CardDescription>
      </CardHeader>
      {quiet ? null : (
        // One readable column: on a wide screen the numbers stay near their names.
        <CardContent className="flex max-w-2xl flex-col gap-4">
          <Meter usage={data} />
          <ByPurpose usage={data} />
          <Notes usage={data} share={share} />
        </CardContent>
      )}
    </Card>
  )
}
