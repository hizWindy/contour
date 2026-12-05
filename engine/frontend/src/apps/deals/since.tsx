/**
 * Since your last contact (PLAN-V32 choice 17), in "Do this week": the company's news since the
 * deal's last contact, from its fresh research report, made by code with no Claude. The server
 * sends it only for a person with the Research tick, and only when there is news
 * (`DealOut.since_last_contact`); otherwise the part is left out.
 *
 * - **The heading says since when:** "Since your last contact · call on 2 Nov", "· 2 Nov" when that
 *   contact wasn't a call, "· none on record" with none.
 * - **Up to 3 lines, newest first,** as the server orders them: "28 Nov · Started hiring 40 roles
 *   in Sydney. · jobs.example.com", the date short, then the source by name (Property Daily,
 *   Arealytics, Core Signal, HubSpot, Signal Hire) or a web page's site, linked in a new tab.
 * - **A "Research report" link,** at the end of the heading's row, opens the report it came
 *   from. It sits there to keep "Do this week" short (TBC at the look).
 */
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import type { SinceItem, SinceLastContact } from '@/api/types'
import { reportPath } from '@/apps/research/params'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { opensHubSpot } from '@/components/sources/words'
import { safeHref } from '@/lib/safe-href'
import { NEW_TAB, RESEARCH_REPORT, sinceDate, sinceSource, sinceTitle } from './page-words'

/** The most lines the part shows (choice 17). */
const MOST = 3

/** A sign's source, by name: a link in a new tab when it has a page this person may open. */
function SourceName({ item }: { item: SinceItem }) {
  const opens = useOpensHubSpot()
  const name = sinceSource(item)
  const href = safeHref(item.source_url)
  // A HubSpot page hides for someone with no HubSpot user, who has no HubSpot login.
  const hidden =
    href !== null && !opens && opensHubSpot(item.source === 'hubspot' ? 'hubspot' : 'web', href)
  if (!href || hidden) return <span>{name}</span>
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex items-center gap-0.5 rounded-sm underline decoration-input underline-offset-4 hover:decoration-current"
    >
      {name}
      <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="sr-only"> {NEW_TAB}</span>
    </a>
  )
}

export function SinceLast({ since, today }: { since: SinceLastContact; today: string }) {
  const items = since.items.slice(0, MOST)
  if (items.length === 0) return null
  return (
    <section aria-labelledby="deal-since" className="flex flex-col gap-1.5 text-ui">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="deal-since" className="font-semibold text-balance">
          {sinceTitle(since, today)}
        </h3>
        <Link
          to={reportPath(since.report_id)}
          className="inline-flex w-fit items-center gap-1 rounded-sm text-caption underline decoration-input underline-offset-4 hover:decoration-current"
        >
          {RESEARCH_REPORT}
          <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
        </Link>
      </div>
      <ul className="flex flex-col gap-1">
        {items.map((item, index) => (
          <li
            key={`${String(index)}-${item.date}-${item.label}`}
            className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"
          >
            <time dateTime={item.date} className="text-muted-foreground">
              {sinceDate(item.date, today)}
            </time>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span className="min-w-0">{item.what_happened}</span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span className="text-caption text-muted-foreground">
              <SourceName item={item} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
