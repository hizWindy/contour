/**
 * Admin's Search log points to Leads that worked (PLAN-V35 T5-6, choice 37): one quiet line over
 * the log that names what the Lead Finder should look for more, with a link to where it shows,
 * Reporting's BD pipeline.
 *
 * - **Only with the BD pipeline tick:** the numbers are that report's, so nobody else is asked
 *   for them, and nothing shows.
 * - **Before it has enough months,** the line says "Not enough data yet", and still links there.
 * - **Quiet when it can't be read:** the log is the page; a side line never puts an error over it.
 *
 * A free read of saved months (`GET /dashboards/bd/leads-worked`): no AI and no count.
 */
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, TrendingUp } from 'lucide-react'
import { Link } from 'react-router'
import { meQueryOptions } from '@/api/hooks/auth'
import { useLeadsWorked } from '@/api/hooks/report-helpers'
import { lookForLine, notEnoughLine, OPEN_BD } from '@/apps/dashboards/leads-worked-words'
import { canUse } from '@/auth/can'
import { appPath } from '@/lib/safe-href'

export function LeadsWorkedLink() {
  // Who is signed in is known before a page draws: this reads the saved answer and never asks
  // for it, so the log stays the page's first request.
  const { data: signIn } = useQuery({ ...meQueryOptions(), enabled: false })
  const allowed = canUse(signIn, 'dashboards.bd')
  const { data } = useLeadsWorked(allowed)
  if (!allowed || !data) return null
  const href = appPath(data.link)
  if (href === null) return null
  const ready = data.status === 'ready'
  const labels = data.look_for.map((pick) => pick.label)
  // Ready with nothing standing out: there is nothing to suggest, so nothing to say here.
  if (ready && labels.length === 0) return null
  return (
    <p
      data-slot="leads-worked-link"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui text-pretty text-muted-foreground"
    >
      <span className="flex items-start gap-1.5">
        <TrendingUp aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {ready ? lookForLine(labels) : notEnoughLine(data.status_words)}
      </span>
      <Link
        to={href}
        className="inline-flex min-h-6 items-center gap-1 rounded-sm text-link underline-offset-4 hover:underline touch:min-h-11"
      >
        {OPEN_BD}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </p>
  )
}
