/**
 * One deal's page (PLAN-V29 T5-5), at `/deals/:dealId`, carrying the list it was opened from
 * (`owner`, `rating`, `q`, `sort`, `flag`), so it knows its place and the deals around it. Since
 * PLAN-V32 (Part 2, choices 11 to 16) it starts with the action, and shows each point once:
 *
 * 1. **The top bar** (11): "← Deals" on the left, back to the list as before; on the right, "Deal
 *    3 of 20", then Previous (K) and Next (J), in the same list. They take this page's place in
 *    the history, so Back still goes to the list. The next deal is fetched ahead, free.
 * 2. **The header** (12): the deal's name, then one line: the company (a link to its page), the
 *    stage and its days, the amount, the close date in words and the owner, "Northwind Logistics ·
 *    Proposal for 38 days · A$1.2M · closes 19 Dec, in 15 days · Priya N.". A part with no value
 *    is left out.
 *    Under it, for someone with the Ops tick, the deal's job in Ops in one line, when it has one
 *    (PLAN-V35 T4-4, `apps/ops/job-lines.tsx`): "Job in Ops: On site. Handover due Thu 10 Dec. On
 *    time." A won deal is closed in HubSpot, so this page says "This deal isn't active" for it:
 *    its job's line shows there too, so a won deal's address still leads to its job.
 * 3. **The verdict block** (PLAN-V40 choice 15, `review.tsx`): the word, Admin and Engagement
 *    (`scores.tsx`), the verdict's sentence, its reasons, and the review's quiet line ("Based
 *    on…", the AI-made mark, Review again). Before a review, the checks' version and what the
 *    review is doing.
 * 4. **"Do this week"** (13, `this-week.tsx`): the action and its button, the page's one Navy
 *    button, beside Since your last contact.
 * 5. **The gaps' one line** (PLAN-V40 choice 17, `gaps.tsx`): "HubSpot needs 4 fixes: …", with
 *    Send to {owner} and Show. It heads the left column, not the full width (choice 15, TBC at the
 *    look): the side panel is the taller column, so the line costs no height there, and the page
 *    stays under 1,300px at 1280. It replaces "Missing for the {stage} stage", which a server
 *    before PLAN-V40 still gets, lower in the left column.
 * 6. **The left column** (14), about 60%: the gaps, Next steps, then Ask {owner} on someone
 *    else's deal (PLAN-V40 choice 12), else Ask on the next call (`steps.tsx`).
 * 7. **The side panel** (15, `side-panel.tsx`), about 40%: Risks, People and In HubSpot.
 * 8. **The bottom** (16, `bottom.tsx`): Suggested email, All checks and All HubSpot fields, closed.
 *
 * The review starts once the page has been open a moment, never on a fetch ahead. Until it is
 * ready, the quick review from the deal's checks shows in its place, at once (PLAN-V31 T1-3),
 * and the verdict is the checks' (PLAN-V40 T2-2). Each action's button is `actions.tsx`. On a
 * phone (390px, choice 21) the halves and columns stack in the same order, the side panel after
 * the left column, and nothing scrolls sideways.
 */
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Briefcase, CalendarX2 } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { toApiProblem } from '@/api/client'
import { dealQueryOptions, useDeal, type DealPageQuery } from '@/api/hooks/deals'
import type { DealLink, DealOut } from '@/api/types'
import { DealJobLine } from '@/apps/ops/job-lines'
import { FeatureGuard } from '@/auth/guard'
import { useIsHidden } from '@/auth/can'
import { useNextStepAccess } from '@/components/next-step/access'
import { companyHref } from '@/components/next-step/steps'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { PageHeader } from '@/components/page-header'
import { Pending } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { useListKeyboard } from '@/hooks/useListKeyboard'
import { HOLD_MS } from '@/lib/hold'
import { sparing } from '@/shell/preload'
import { TaskHostDialog } from './actions'
import { BottomParts } from './bottom'
import { GapsPart, MissingPart } from './gaps'
import {
  dealHref,
  openedFromLink,
  pageQuery,
  readDeals,
  writeDeals,
  type NextDealState,
} from './params'
import { useActionAccess, useTaskHost } from './page-data'
import { verdictOf } from './quick-review'
import { VerdictBlock } from './review'
import { useReviewView } from './review-view'
import { SidePanel } from './side-panel'
import { AskNext, NextSteps } from './steps'
import { DoThisWeek } from './this-week'
import { DEALS, ME_ID, NEXT_DEAL, placeWords, PREVIOUS_DEAL, shortName, stageWords } from './words'
import { BACK_TO, closeLine, NEXT, PREVIOUS } from './page-words'

/**
 * "← Deals": back to the list, as the shared Back button does it. Opened from the list, it goes
 * back in the history, with the list's filters and place; opened from a link, it links to the
 * list. Either way a screen reader hears "Back to Deals".
 */
function BackToDeals({ to, cameFromHere }: { to: string; cameFromHere: boolean }) {
  const navigate = useNavigate()
  const name = `${BACK_TO} ${DEALS}`
  const words = (
    <>
      <ArrowLeft aria-hidden="true" />
      {DEALS}
    </>
  )
  if (!cameFromHere) {
    return (
      <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit touch:h-11">
        <Link to={to} aria-label={name}>
          {words}
        </Link>
      </Button>
    )
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="-ml-2 w-fit touch:h-11"
      aria-label={name}
      onClick={() => {
        void navigate(-1)
      }}
    >
      {words}
    </Button>
  )
}

function Step({
  link,
  label,
  name,
  letter,
  onGo,
  next,
}: {
  link: DealLink | null
  label: string
  /** For a screen reader: "Next deal". */
  name: string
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
      aria-label={name}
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

/**
 * The header's line (choice 12): the company, the stage and its days, the amount, the close date
 * in words and the owner, each left out when it has no value.
 */
function HeaderLine({ deal, today }: { deal: DealOut; today: string }) {
  const row = deal.deal
  const access = useNextStepAccess()
  const company = row.company_name.trim()
  const close = closeLine(row.close_date, today)
  const owner = row.owner?.trim()
  const parts: { key: string; part: ReactNode }[] = []
  if (company) {
    parts.push({
      key: 'company',
      part:
        access.companies && row.company_key ? (
          <Link
            to={companyHref(row.company_key)}
            className="rounded-sm text-foreground underline decoration-input underline-offset-4 hover:decoration-current"
          >
            {company}
          </Link>
        ) : (
          <span className="text-foreground">{company}</span>
        ),
    })
  }
  if (row.stage?.trim())
    parts.push({ key: 'stage', part: stageWords(row.stage, row.days_in_stage) })
  if (row.amount_aud) {
    parts.push({
      key: 'amount',
      part: <Money value={row.amount_aud} currency="AUD" decimals={0} compact />,
    })
  }
  if (close) {
    parts.push({
      key: 'close',
      part: close.overdue ? (
        <span data-overdue="true" className="inline-flex items-center gap-1 text-destructive-ink">
          <CalendarX2 aria-hidden="true" className="size-3.5 shrink-0" />
          {close.words}
        </span>
      ) : (
        close.words
      ),
    })
  }
  if (owner) {
    parts.push({
      key: 'owner',
      part: (
        <span title={owner}>
          <span aria-hidden="true">{shortName(owner)}</span>
          <span className="sr-only">Owner: {owner}</span>
        </span>
      ),
    })
  }
  return (
    <span data-slot="deal-line">
      {parts.map(({ key, part }, index) => (
        <Fragment key={key}>
          {/* The dot stays with the part before it, so a phone breaks the line after it. */}
          {index > 0 ? <span aria-hidden="true">{'\u00a0· '}</span> : null}
          {index > 0 ? <span className="sr-only">, </span> : null}
          {/* A company's name may be long, so it may wrap; the other parts are short and don't. */}
          <span className={key === 'company' ? undefined : 'whitespace-nowrap'}>{part}</span>
        </Fragment>
      ))}
    </span>
  )
}

/**
 * The page's header: the deal's name and its line. The line is facts, not reading text, so it
 * runs the header's width (DESIGN.md "Line length"), and wraps between its parts on a phone.
 */
function DealHeader({ deal, today }: { deal: DealOut; today: string }) {
  return (
    <PageHeader
      icon={Briefcase}
      tone="companies"
      title={deal.deal.name}
      description={<HeaderLine deal={deal} today={today} />}
      className="[&_p]:max-w-none"
    />
  )
}

function DealView({ deal, holdMs = HOLD_MS }: { deal: DealOut; holdMs?: number }) {
  const today = deal.checked_on
  const view = useReviewView(deal)
  const access = useActionAccess(deal, Boolean(view.body?.email))
  const noTasks = useIsHidden('assistant')
  const tasks = useTaskHost()
  // "Draft the email": the bottom part opens, comes into view and takes the focus (choice 18).
  const [emailOpen, setEmailOpen] = useState(false)
  const [emailAsked, setEmailAsked] = useState(0)
  const emailRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (emailAsked === 0) return
    const part = emailRef.current
    part?.scrollIntoView({ block: 'nearest' })
    part?.focus({ preventScroll: true })
  }, [emailAsked])
  const onEmail = (): void => {
    setEmailOpen(true)
    setEmailAsked((now) => now + 1)
  }
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <VerdictBlock deal={deal} view={view} verdict={verdictOf(deal, view.body)} />
      <DoThisWeek
        deal={deal}
        view={view}
        access={access}
        today={today}
        onEmail={onEmail}
        onTask={tasks.open}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div data-slot="deal-left" className="flex min-w-0 flex-col gap-4">
          <GapsPart deal={deal} view={view} access={access} holdMs={holdMs} />
          <NextSteps
            deal={deal}
            view={view}
            access={access}
            onEmail={onEmail}
            onTask={tasks.open}
          />
          <AskNext deal={deal} view={view} />
          {/* A server before PLAN-V40 sends no gaps: the stage's missing fields, as before. */}
          {deal.gaps ? null : (
            <MissingPart deal={deal} view={view} canAct={access.canAct} holdMs={holdMs} />
          )}
        </div>
        <SidePanel deal={deal} today={today} />
      </div>
      <BottomParts
        deal={deal}
        view={view}
        // `canTask` minus "has a HubSpot user", which the email's own part asks itself.
        canTask={access.canAct && !noTasks}
        emailOpen={emailOpen}
        onEmailOpenChange={setEmailOpen}
        emailRef={emailRef}
        holdMs={holdMs}
      />
      <TaskHostDialog host={tasks} holdMs={holdMs} />
    </div>
  )
}

/**
 * The page while the deal loads: the header, the verdict, the box, the gaps' line and the two
 * columns, at their size.
 */
function DealPending() {
  return (
    <Pending label="Loading the deal.">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2 py-3">
          <Skeleton className="h-7 w-72 max-w-full" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-96 max-w-full" />
          <Skeleton className="h-5 w-full max-w-prose" />
          <Skeleton className="h-16 w-full max-w-prose" />
        </div>
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-8 w-full max-w-xl" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    </Pending>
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

  // Next and Previous, J and K: the deals around this one, in the same list. This page's place in
  // the history goes to the next one, so Back returns to the list. A deal opened from a link has
  // no list of ours behind it: Back links to the list instead, and still does after Next.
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
    <div data-slot="deal-page" className="flex min-w-0 flex-col gap-4 text-pretty">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <BackToDeals to={`/deals${listSearch ? `?${listSearch}` : ''}`} cameFromHere={!fromLink} />
        {data ? (
          <nav aria-label="Other deals in the list" className="flex flex-wrap items-center gap-2">
            {place ? <span className="text-ui text-muted-foreground">{place}</span> : null}
            <Step
              link={previous}
              label={PREVIOUS}
              name={PREVIOUS_DEAL}
              letter="K"
              onGo={goTo}
              next={false}
            />
            <Step link={next} label={NEXT} name={NEXT_DEAL} letter="J" onGo={goTo} next />
          </nav>
        ) : null}
      </div>
      {deal.error ? (
        <>
          <PageHeader icon={Briefcase} tone="companies" title="Deal" />
          <ErrorState
            error={deal.error}
            context="This deal couldn't be loaded."
            onRetry={() => void deal.refetch()}
          />
          {/* A won deal isn't on the Deals tab any more: its job in Ops is where it went. */}
          {toApiProblem(deal.error).code === 'deal_not_active' ? (
            <DealJobLine dealId={dealId} />
          ) : null}
        </>
      ) : data ? (
        <>
          <DealHeader deal={data} today={data.checked_on} />
          <DealJobLine dealId={dealId} className="-mt-2 px-0.5" />
          {/* Drawn again for each deal, so its review starts fresh. */}
          <DealView key={dealId} deal={data} />
        </>
      ) : (
        <DealPending />
      )}
    </div>
  )
}

export default function DealPage() {
  return (
    <FeatureGuard feature="companies.deals" page="Deals">
      <DealPageContent />
    </FeatureGuard>
  )
}
