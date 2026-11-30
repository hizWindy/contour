/**
 * Deals (PLAN-V29 T5-5, choice 36): the active deals in HubSpot, red first, then amber, then
 * green, each with its rating, its top flag and one suggested step. A free read of our HubSpot
 * copy. Behind the Deals tick, and a Viewer may look.
 *
 * - **Whose deals:** Me first, a teammate, or everyone (`owner-picker.tsx`). Without a HubSpot
 *   owner there is no Me: the list is everyone's, and the page says why.
 * - **The rating** (All, Red, Amber, Green) and the words searched narrow the list. One sentence
 *   says the owner's counts: "You have 20 active deals: 3 red, 5 amber and 12 green."
 * - The choices live in the address (`params.ts`), so a link or Back shows the same list.
 * - **A row opens the deal's page,** carrying the list, so the page knows its place and its next
 *   deal (J, K and Next deal). J and K move through the rows, and Enter opens one. A pointer
 *   resting on a row loads its deal first (free: a deal's page never starts its paid review).
 */
import { Briefcase, Search } from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router'
import { dealQueryOptions, useDealOwners, useDeals } from '@/api/hooks/deals'
import { FeatureGuard } from '@/auth/guard'
import { DataTable } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Segmented } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { PendingText } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useDebounced } from '@/hooks/useDebounced'
import { sparing } from '@/shell/preload'
import { dealColumns } from './columns'
import { OwnerPicker } from './owner-picker'
import {
  dealHref,
  listQuery,
  MAX_TEXT,
  NO_STATE,
  ownerOf,
  PAGE_SIZE,
  pageQuery,
  RATINGS,
  readDeals,
  writeDeals,
  type DealsState,
} from './params'
import { countsSentence, DEALS, DEALS_DESCRIPTION, EVERYONE_ID, ME_ID, RATING_WORDS } from './words'

/** The words searched, handed on once typing pauses. A change from outside shows in the box. */
function SearchBox({ value, onSettle }: { value: string; onSettle: (value: string) => void }) {
  const [text, setText] = useState(value)
  const [outside, setOutside] = useState(value)
  if (value !== outside) {
    setOutside(value)
    setText(value)
  }
  const settled = useDebounced(text, 250)
  const settle = useEffectEvent((next: string) => {
    if (next !== value) onSettle(next)
  })
  useEffect(() => {
    settle(settled)
  }, [settled])
  return (
    <div className="relative w-64 max-sm:w-full">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label="Search deals by deal or company name"
        placeholder="Deal or company"
        // 16px text on a touch screen, so an iPhone doesn't zoom in on focus.
        className="h-8 pl-8 touch:h-11 touch:pl-9 touch:text-body max-sm:text-body"
        value={text}
        maxLength={MAX_TEXT}
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
    </div>
  )
}

function Empty({
  filtered,
  sentence,
  onClear,
}: {
  filtered: boolean
  sentence: string | null
  onClear: () => void
}) {
  if (filtered) {
    return (
      <EmptyState
        title="No deals match."
        description="Pick All, or clear the search, to see more."
        headingLevel={3}
        action={
          <Button type="button" variant="outline" onClick={onClear}>
            Clear the filters
          </Button>
        }
      />
    )
  }
  return (
    <EmptyState
      title="No active deals."
      description={sentence ?? 'Deals show here once HubSpot has some, after its next sync.'}
      headingLevel={3}
    />
  )
}

function DealsContent() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const state = readDeals(params)
  const owners = useDealOwners()
  const owner = ownerOf(state, owners.data)
  const deals = useDeals(listQuery(state, owner))
  const [active, setActive] = useState<string | null>(null)
  // Until the picker answers, an empty list of Me's may only mean there is no Me: it waits for
  // the picker, so "No active deals." never shows for a moment before everyone's deals.
  const early = state.owner === null && owners.isPending && deals.data?.total === 0
  const page = early ? undefined : deals.data
  const filtered = state.rating !== null || state.q.trim() !== ''

  const go = (next: DealsState): void => {
    setParams(writeDeals(next), { replace: true, preventScrollReset: true })
  }
  // The default owner (Me, or everyone without a Me) stays out of the address.
  const pickOwner = (next: string): void => {
    const fallback = owners.data && owners.data.me === null ? EVERYONE_ID : ME_ID
    go({ ...state, owner: next === fallback ? null : next, page: 0 })
  }
  const openDeal = (dealId: string): void => {
    void navigate(dealHref(dealId, state, owner))
  }
  // A pointer resting on a row: its page starts loading. Free, and it starts no review.
  const startDeal = (dealId: string): void => {
    if (!sparing()) {
      void queryClient.prefetchQuery(dealQueryOptions(dealId, pageQuery(state, owner)))
    }
  }
  const meSentence = owners.data?.me === null ? owners.data.me_sentence : null

  return (
    <>
      <PageHeader icon={Briefcase} tone="companies" title={DEALS} description={DEALS_DESCRIPTION} />
      <div className="flex flex-col gap-2">
        <div
          role="search"
          aria-label="Filter the deals"
          className="flex flex-wrap items-center gap-2"
        >
          <OwnerPicker owners={owners.data} value={owner} onChange={pickOwner} />
          <Segmented
            size="sm"
            aria-label="Rating"
            value={state.rating ?? 'all'}
            options={[
              { value: 'all', label: 'All' },
              ...RATINGS.map((rating) => ({ value: rating, label: RATING_WORDS[rating] })),
            ]}
            onChange={(value) => {
              go({ ...state, rating: value === 'all' ? null : value, page: 0 })
            }}
          />
          <SearchBox
            value={state.q}
            onSettle={(q) => {
              go({ ...state, q, page: 0 })
            }}
          />
        </div>
        {meSentence ? <p className="text-caption text-muted-foreground">{meSentence}</p> : null}
        {owners.error ? (
          <p className="text-caption text-muted-foreground">
            The owners couldn&apos;t be loaded, so the list shows{' '}
            {owner === ME_ID ? 'your deals' : 'these deals'}.
          </p>
        ) : null}
        {deals.error ? null : page ? (
          <p className="text-caption text-muted-foreground">{countsSentence(page)}</p>
        ) : (
          <p className="text-caption">
            <PendingText label="Counting the deals." className="w-72" />
          </p>
        )}
      </div>
      {deals.error ? (
        <ErrorState
          error={deals.error}
          context="The deals couldn't be loaded."
          onRetry={() => void deals.refetch()}
        />
      ) : (
        <DataTable
          label="Deals"
          columns={dealColumns(owner === EVERYONE_ID)}
          data={page?.items ?? []}
          getRowId={(row) => row.deal_id}
          page={{ pageIndex: state.page, pageSize: PAGE_SIZE, total: page?.total ?? 0 }}
          onPageChange={(pageIndex) => {
            go({ ...state, page: pageIndex })
          }}
          activeRowId={active}
          onActiveRowChange={(dealId) => {
            setActive(dealId)
            startDeal(dealId)
          }}
          onOpenRow={openDeal}
          onRowIntent={startDeal}
          loading={deals.isFetching || early}
          empty={
            <Empty
              filtered={filtered}
              sentence={page?.sentence ?? null}
              onClear={() => {
                go({ ...NO_STATE, owner: state.owner })
              }}
            />
          }
        />
      )}
    </>
  )
}

export default function DealsPage() {
  return (
    <FeatureGuard feature="companies.deals" page="Deals">
      <DealsContent />
    </FeatureGuard>
  )
}
