/**
 * One deal's page (PLAN-V29 T5-5, choices 33 to 36), at `/deals/:dealId`, carrying the list it was
 * opened from (`owner`, `rating`, `q`), so it knows its place ("Deal 3 of 20") and the deals
 * around it.
 *
 * - **At the top:** its rating, its top flag with one suggested step, and what its stage is
 *   missing ("Missing: amount, close date").
 * - **The review** (`review.tsx`): what to do this week, next steps, what's missing, the fields
 *   the calls can fill with Update HubSpot, and the suggested email with Copy and Make it a task.
 *   It starts once the page has been open a moment, never on a fetch ahead.
 * - **Beside it:** what HubSpot has (stage, days in it, amount, dates, next step, Contour's own
 *   fields), every check, the contacts, and the stage's good next steps from the playbook.
 * - **Next deal** (and J), and the previous one (K), in the same list. The next deal is fetched
 *   ahead, free. They take this page's place in the history, so Back goes to the list.
 */
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CircleCheck,
  CircleDashed,
  ExternalLink,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { dealQueryOptions, useDeal, type DealPageQuery } from '@/api/hooks/deals'
import type { DealCheck, DealLink, DealOut } from '@/api/types'
import { useCanWrite } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { BackButton } from '@/components/back-button'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { PageHeader } from '@/components/page-header'
import { PendingDetail } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Kbd } from '@/components/ui/kbd'
import { useListKeyboard } from '@/hooks/useListKeyboard'
import { formatDate, formatNumber, pluralise } from '@/lib/format'
import { safeHref } from '@/lib/safe-href'
import { sparing } from '@/shell/preload'
import {
  dealHref,
  openedFromLink,
  pageQuery,
  readDeals,
  writeDeals,
  type NextDealState,
} from './params'
import { RatingMark } from './rating'
import { ReviewSection } from './review'
import { ME_ID, NEXT_DEAL, placeWords, PREVIOUS_DEAL } from './words'

function Facts({ lines }: { lines: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-ui">
      {lines.map((line) => (
        <div key={line.label} className="contents">
          <dt className="text-muted-foreground">{line.label}</dt>
          <dd className="min-w-0 break-words">{line.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Sentence case for a field's label: Contour's own HubSpot fields come as "strong incumbent". */
function firstUpper(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1)
}

const notSet = <span className="text-muted-foreground">Not set</span>

function WhatHubSpotHas({ deal }: { deal: DealOut }) {
  const row = deal.deal
  // No HubSpot user, no HubSpot login: the link is hidden for them, as everywhere (PLAN-V23 T3-4).
  const opens = useOpensHubSpot()
  const href = opens ? safeHref(row.hubspot_url) : null
  const lines = [
    { label: 'Stage', value: row.stage ?? 'Not known' },
    {
      label: 'Time in stage',
      value: row.days_in_stage === null ? 'Not known' : pluralise(row.days_in_stage, 'day'),
    },
    { label: 'Pipeline', value: row.pipeline ?? 'Not known' },
    {
      label: 'Amount',
      value: row.amount_aud ? <Money value={row.amount_aud} currency="AUD" decimals={0} /> : notSet,
    },
    { label: 'Close date', value: row.close_date ? formatDate(row.close_date) : notSet },
    {
      label: 'Last contact',
      value: row.last_contact ? formatDate(row.last_contact) : 'None on record',
    },
    { label: 'Next step', value: deal.next_step ?? notSet },
    { label: 'Next activity', value: deal.next_activity ? formatDate(deal.next_activity) : notSet },
    { label: 'Owner', value: row.owner ?? 'No owner' },
    {
      label: 'Contacts',
      value: deal.contacts_count === null ? 'Not known' : pluralise(deal.contacts_count, 'contact'),
    },
    ...deal.fields.map((field) => ({ label: firstUpper(field.label), value: field.value })),
  ]
  return (
    <Card>
      <CardHeader>
        <h2 className="text-section font-semibold">In HubSpot</h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Facts lines={lines} />
        {href ? (
          <Button asChild variant="outline" size="sm" className="w-fit touch:h-11">
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              <ExternalLink aria-hidden="true" />
              Open in HubSpot
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </Button>
        ) : null}
        <p className="text-caption text-muted-foreground">
          From our copy of HubSpot, checked on {formatDate(deal.checked_on)}.
        </p>
      </CardContent>
    </Card>
  )
}

function CheckRow({ check }: { check: DealCheck }) {
  const flagged = check.state === 'flag'
  return (
    <li className="flex items-start gap-2">
      {flagged ? (
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-review" />
      ) : (
        <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="flex min-w-0 flex-col">
        <span>{check.words}</span>
        {flagged && check.action ? (
          <span className="text-caption text-muted-foreground">{check.action}</span>
        ) : null}
      </span>
    </li>
  )
}

/**
 * Every check (most important first): the flags, each with its one suggested step; the ones that
 * can't say yet, like "Needs HubSpot contacts"; and how many are clear.
 */
function Checks({ checks }: { checks: readonly DealCheck[] }) {
  const said = checks.filter((check) => check.state !== 'clear' && check.words)
  const clear = checks.filter((check) => check.state === 'clear').length
  return (
    <Card>
      <CardHeader>
        <h2 className="text-section font-semibold">The checks</h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-ui">
        {said.length > 0 ? (
          <ul aria-label="What the checks found" className="flex flex-col gap-2">
            {said.map((check) => (
              <CheckRow key={check.id} check={check} />
            ))}
          </ul>
        ) : null}
        {clear > 0 ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-pass" />
            {said.length === 0
              ? `All ${formatNumber(clear)} checks are clear.`
              : `${pluralise(clear, 'other check')} ${clear === 1 ? 'is' : 'are'} clear.`}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function Contacts({ deal }: { deal: DealOut }) {
  const contacts = deal.contacts
  return (
    <Card>
      <CardHeader>
        <h2 className="text-section font-semibold">Contacts on the deal</h2>
      </CardHeader>
      <CardContent className="text-ui">
        {contacts === null ? (
          <p className="text-muted-foreground">
            HubSpot&apos;s contacts aren&apos;t in our copy yet.
          </p>
        ) : contacts.length === 0 ? (
          <p className="text-muted-foreground">No contacts on this deal.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {contacts.map((person, index) => (
              <li key={`${String(index)}-${person.name ?? ''}`} className="flex flex-col">
                <span className="font-semibold">{person.name ?? 'Name not given'}</span>
                {person.job_title ? (
                  <span className="text-muted-foreground">{person.job_title}</span>
                ) : null}
                <span className="text-caption text-muted-foreground">
                  {person.last_contact
                    ? `Last contact ${formatDate(person.last_contact)}`
                    : 'No contact on record'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** The playbook's good next steps at this stage (TBC with Levi, L9). */
function AtThisStage({ deal }: { deal: DealOut }) {
  return (
    <Card>
      <CardHeader>
        <h2 className="text-section font-semibold">At this stage</h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-ui">
        {!deal.stage_listed ? (
          <p className="text-muted-foreground">
            The playbook doesn&apos;t list this stage yet, so it suggests nothing.
          </p>
        ) : deal.next_steps.length === 0 ? (
          <p className="text-muted-foreground">The playbook has no next steps for this stage.</p>
        ) : (
          <ul
            aria-label="Good next steps at this stage"
            className="flex list-disc flex-col gap-1.5 pl-5"
          >
            {deal.next_steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function DealView({ deal }: { deal: DealOut }) {
  const canAct = useCanWrite('companies.deals')
  const row = deal.deal
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <section aria-label="The deal at a glance" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <RatingMark rating={row.rating} />
            {row.top_flag ? (
              <span className="text-ui font-semibold">{row.top_flag.words}</span>
            ) : (
              <span className="text-ui text-muted-foreground">No flags.</span>
            )}
          </div>
          {row.top_flag?.action ? <p className="text-ui">{row.top_flag.action}</p> : null}
          {deal.missing_words ? (
            <p className="text-ui text-muted-foreground">{deal.missing_words}</p>
          ) : null}
        </section>
        <ReviewSection deal={deal} canAct={canAct} />
      </div>
      <aside aria-label="About the deal" className="flex min-w-0 flex-col gap-6">
        <WhatHubSpotHas deal={deal} />
        <Checks checks={deal.checks} />
        <Contacts deal={deal} />
        <AtThisStage deal={deal} />
      </aside>
    </div>
  )
}

function Step({
  link,
  label,
  letter,
  onGo,
  next,
}: {
  link: DealLink | null
  label: string
  letter: string
  onGo: (link: DealLink) => void
  next: boolean
}) {
  return (
    <Button
      type="button"
      variant={next ? 'outline' : 'ghost'}
      size="sm"
      className="touch:h-11"
      disabled={link === null}
      title={link ? link.name : undefined}
      onClick={() => {
        if (link) onGo(link)
      }}
    >
      {next ? null : <ArrowLeft aria-hidden="true" />}
      {label}
      {next ? <ArrowRight aria-hidden="true" /> : null}
      <Kbd aria-hidden="true" className="max-sm:hidden">
        {letter}
      </Kbd>
    </Button>
  )
}

function DealPageContent() {
  const { dealId = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const state = readDeals(params)
  // The list it was opened from: the link carries its owner; a shared link without one is Me's.
  const owner = state.owner ?? ME_ID
  const query: DealPageQuery = pageQuery(state, owner)
  const deal = useDeal(dealId, query)
  const data = deal.data

  // Next deal, J and K: the deals around this one, in the same list. This page's place in the
  // history goes to the next one, so Back returns to the list. A deal opened from a link has no
  // list of ours behind it: Back links to the list instead, and still does after Next deal.
  const fromLink = openedFromLink(useLocation())
  const goTo = (link: DealLink): void => {
    const carried: NextDealState = { fromLink }
    void navigate(dealHref(link.deal_id, state, owner), { replace: true, state: carried })
  }
  const previous = data?.previous ?? null
  const next = data?.next ?? null
  const ids = [previous?.deal_id, dealId, next?.deal_id].filter(
    (id): id is string => typeof id === 'string',
  )
  useListKeyboard({
    enabled: data !== undefined,
    ids,
    activeId: dealId,
    onActiveChange: (id) => {
      if (next && id === next.deal_id) goTo(next)
      else if (previous && id === previous.deal_id) goTo(previous)
    },
  })
  // The next deal is fetched ahead: free, and it starts no review.
  const nextId = next?.deal_id
  const queryKey = JSON.stringify(query)
  useEffect(() => {
    if (!nextId || sparing()) return
    void client.prefetchQuery(dealQueryOptions(nextId, JSON.parse(queryKey) as DealPageQuery))
  }, [client, nextId, queryKey])

  const place = data ? placeWords(data.position, data.total) : null
  const listSearch = writeDeals({ ...state, page: 0 }).toString()
  return (
    <>
      <BackButton
        fallbackTo={`/deals${listSearch ? `?${listSearch}` : ''}`}
        fallbackLabel="Deals"
        cameFromHere={!fromLink}
      />
      <PageHeader
        icon={Briefcase}
        tone="companies"
        title={data?.deal.name ?? 'Deal'}
        description={
          data
            ? [data.deal.company_name, data.deal.stage, place].filter(Boolean).join(' · ')
            : 'One deal, its checks and what to do this week.'
        }
        actions={
          data ? (
            <nav aria-label="Other deals in the list" className="flex flex-wrap items-center gap-2">
              <Step link={previous} label={PREVIOUS_DEAL} letter="K" onGo={goTo} next={false} />
              <Step link={next} label={NEXT_DEAL} letter="J" onGo={goTo} next />
            </nav>
          ) : null
        }
      />
      {deal.error ? (
        <ErrorState
          error={deal.error}
          context="This deal couldn't be loaded."
          onRetry={() => void deal.refetch()}
        />
      ) : data ? (
        // Drawn again for each deal, so its review starts fresh.
        <DealView key={dealId} deal={data} />
      ) : (
        <PendingDetail label="Loading the deal." titled={false} />
      )}
    </>
  )
}

export default function DealPage() {
  return (
    <FeatureGuard feature="companies.deals" page="Deals">
      <DealPageContent />
    </FeatureGuard>
  )
}
