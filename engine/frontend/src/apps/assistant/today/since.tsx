/**
 * Since yesterday (PLAN-V33 T4-3, choice 23): one line under the greeting. "Since yesterday: 2 new
 * leads, Northwind moved to Proposal, 1 company in the news and 1 pre-read sent to you." On a
 * Monday it starts "Since Friday" (the server's words).
 *
 * - **Each count is a link** to the page that shows it (the server's link, a page of this app
 *   only). The news has no one page for more than one company: it lands on "Worth a call this
 *   month" here, where "Jump on this now" lists them.
 * - **With nothing to say,** the line is left out (the server sends none).
 */
import { Link } from 'react-router'
import type { TodaySince } from '@/api/types'
import { appPath } from '@/lib/safe-href'
import {
  dealMovedWords,
  dealsMovedWords,
  newLeadsWords,
  newsWords,
  preReadsSentWords,
} from './words'

const LINK = 'rounded-sm text-link underline underline-offset-4'

interface SinceItem {
  key: string
  words: string
  /** A page of the app, an anchor on this page (`#...`), or none. */
  to: string | null
}

/** The line's items, in choice 23's order: new leads, deals that moved, news, pre-reads. */
function sinceItems(since: TodaySince, newsAnchor: string | null): SinceItem[] {
  const items: SinceItem[] = []
  if (since.new_leads) {
    items.push({
      key: 'leads',
      words: newLeadsWords(since.new_leads.count),
      to: appPath(since.new_leads.link),
    })
  }
  const moved = since.deals_moved
  if (moved) {
    const [one] = moved.deals
    items.push({
      key: 'deals',
      words:
        moved.count === 1 && one
          ? dealMovedWords(one.company.name, one.stage)
          : dealsMovedWords(moved.count),
      to: appPath(moved.link),
    })
  }
  if (since.news) {
    items.push({
      key: 'news',
      words: newsWords(since.news.count),
      to: appPath(since.news.link) ?? newsAnchor,
    })
  }
  if (since.pre_reads) {
    items.push({
      key: 'pre-reads',
      words: preReadsSentWords(since.pre_reads.count),
      to: appPath(since.pre_reads.link),
    })
  }
  return items
}

function ItemLink({ item }: { item: SinceItem }) {
  if (!item.to) return <>{item.words}</>
  if (item.to.startsWith('#')) {
    return (
      <a href={item.to} className={LINK}>
        {item.words}
      </a>
    )
  }
  return (
    <Link to={item.to} className={LINK}>
      {item.words}
    </Link>
  )
}

/** The line itself, or nothing. `newsAnchor`: where the news lands on this page, if anywhere. */
export function SinceLine({
  since,
  newsAnchor,
}: {
  since: TodaySince | null | undefined
  newsAnchor: string | null
}) {
  if (!since) return null
  const items = sinceItems(since, newsAnchor)
  if (items.length === 0) return null
  return (
    <span data-slot="since-yesterday" className="block">
      {`${since.words}: `}
      {items.map((item, index) => (
        <span key={item.key}>
          {index === 0 ? null : index === items.length - 1 ? ' and ' : ', '}
          <ItemLink item={item} />
        </span>
      ))}
      .
    </span>
  )
}
