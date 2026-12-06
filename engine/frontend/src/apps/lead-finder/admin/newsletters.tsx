/**
 * Admin, Newsletters (PLAN-V34 T3-4, choices 21 to 24): the newsletters the Lead Finder reads, in
 * the outlets file's order. For each: its name, its kind and what it covers, On or Off, when it
 * was last read, and the items read and companies found in the last 30 days. A property
 * newsletter says it brings no company into a run (choice 24).
 *
 * Read only, like a status list on Health: each row starts with its On or Off badge, so the ones
 * that are on show down the left edge. Switching one on is a change to the outlets file at the
 * laptop, after its terms are read (choice 21), and one quiet line under the list says so. When
 * the file can't be read, the backend's own sentence shows in place of the list.
 */
import { CircleCheck, CircleMinus, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { useNewsletters, type NewsletterList, type NewsletterOut } from '@/api/hooks/newsletters'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PendingCards } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  countsWords,
  EMPTY_NEXT,
  EMPTY_TITLE,
  kindWords,
  lastReadWords,
  NEWSLETTERS,
  OFF,
  ON,
  PROPERTY_NOTE,
  READ_WHEN,
  SCHEDULES,
  SWITCH_ON_LINE,
} from './newsletters-words'

/** On or Off, with its icon, as Health shows a system that is off. */
function OnOff({ on }: { on: boolean }) {
  const Icon = on ? CircleCheck : CircleMinus
  return (
    <Badge variant={on ? 'default' : 'outline'} data-on={on} className="w-16 justify-start">
      <Icon aria-hidden="true" />
      {on ? ON : OFF}
    </Badge>
  )
}

function OutletRow({ outlet, days }: { outlet: NewsletterOut; days: number }) {
  return (
    <li
      data-outlet={outlet.id}
      className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 border-b py-3 last:border-b-0"
    >
      <OnOff on={outlet.on} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold break-words">{outlet.name}</span>
        <span className="text-caption text-muted-foreground">
          {kindWords(outlet.kind, outlet.covers)}
        </span>
        <span className="text-caption text-muted-foreground">
          <span>{lastReadWords(outlet.last_read_at)}.</span>{' '}
          <span>{countsWords(outlet.items_30_days, outlet.companies_30_days, days)}.</span>
        </span>
        {outlet.kind === 'property' ? (
          <span className="text-caption text-pretty text-muted-foreground">{PROPERTY_NOTE}</span>
        ) : null}
      </div>
    </li>
  )
}

function NewslettersCard({ list }: { list: NewsletterList }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{NEWSLETTERS}</h2>
        </CardTitle>
        <CardDescription>
          {READ_WHEN}{' '}
          <Link to="/admin/schedules" className="text-link underline-offset-4 hover:underline">
            {SCHEDULES}
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-ui">
        {list.problem ? (
          // The outlets file can't be read: the backend's one plain sentence, in place of the list.
          <p
            data-slot="newsletters-problem"
            className="flex max-w-prose items-start gap-2 text-review-ink"
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {list.problem}
          </p>
        ) : null}
        {list.items.length > 0 ? (
          <>
            <ul aria-label={NEWSLETTERS}>
              {list.items.map((outlet) => (
                <OutletRow key={outlet.id} outlet={outlet} days={list.days} />
              ))}
            </ul>
            <p className="text-caption text-muted-foreground">{SWITCH_ON_LINE}</p>
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}

export default function AdminNewslettersTab() {
  const newsletters = useNewsletters()
  if (newsletters.error) {
    return (
      <ErrorState
        error={newsletters.error}
        context="The newsletters couldn't be loaded."
        onRetry={() => void newsletters.refetch()}
      />
    )
  }
  if (!newsletters.data) {
    return <PendingCards label="Loading the newsletters." cards={1} lines={6} />
  }
  const list = newsletters.data
  if (list.items.length === 0 && !list.problem) {
    return <EmptyState title={EMPTY_TITLE} description={EMPTY_NEXT} />
  }
  return <NewslettersCard list={list} />
}
