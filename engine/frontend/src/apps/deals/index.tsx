/**
 * Deals (PLAN-V29 T5-5, choice 36; PLAN-V31 Part 5): the active deals in HubSpot, newest first or
 * grouped by rating, each in two lines with its rating, its top flag, its dates in words and one
 * next step. A free read of our HubSpot copy. Behind the Deals tick, and a Viewer may look.
 *
 * - **Whose deals:** Me first, a teammate, or everyone (`owner-picker.tsx`). Without a HubSpot
 *   owner there is no Me: the list is everyone's, and the page says why.
 * - **The order** (PLAN-V31 choice 32): "Newest first", by HubSpot's created date (the default),
 *   or "By rating", in Off track, Needs a look and On track groups that fold (`list.tsx`). Old
 *   deals are only sorted lower, never hidden (choice 39): the Off track filter still finds an old
 *   deal that is off track.
 * - **The rating** in plain words (PLAN-V32 T1-1): All, Off track, Needs a look and On track, each
 *   with its count for the whole list ("All 12, Off track 3, Needs a look 4, On track 5"), and the
 *   words searched narrow the list. The address keeps the codes (`rating=red`). The counts
 *   sentence ("You have 12 active deals: 3 off track, 4 need a look and 5 on track.") is for a
 *   screen reader only now: the switch shows the counts.
 * - **One check's flag** (`flag`, like Reporting's Fix close dates) narrows it too, with one line
 *   that says so and "Show all deals".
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
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Segmented } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useDebounced } from '@/hooks/useDebounced'
import { sparing } from '@/shell/preload'
import { DealList } from './list'
import { OwnerPicker } from './owner-picker'
import {
  dealHref,
  isFiltered,
  listQuery,
  MAX_TEXT,
  NO_STATE,
  ownerOf,
  pageQuery,
  RATINGS,
  readDeals,
  SORTS,
  writeDeals,
  type DealsState,
} from './params'
import {
  countsSentence,
  DEALS,
  DEALS_DESCRIPTION,
  EVERYONE_ID,
  FLAG_ONLY,
  ME_ID,
  ORDER,
  RATING_WORDS,
  SHOW_ALL_DEALS,
  SORT_WORDS,
  withCount,
  type DealFlagId,
} from './words'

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

/** The flag filter's line: what it keeps, and the way back to every deal. */
function FlagLine({ flag, onClear }: { flag: DealFlagId; onClear: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
      {FLAG_ONLY[flag]}
      <Button
        type="button"
        variant="link"
        size="xs"
        className="h-auto p-0 text-caption"
        onClick={onClear}
      >
        {SHOW_ALL_DEALS}
      </Button>
    </p>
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
  // Until the picker answers, an empty list of Me's may only mean there is no Me: it waits for
  // the picker, so "No active deals." never shows for a moment before everyone's deals.
  const early = state.owner === null && owners.isPending && deals.data?.total === 0
  const page = early ? undefined : deals.data
  const groups = page?.groups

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
  // A pointer resting on a row, or J and K landing on it: its page starts loading. Free, and it
  // starts no review.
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
          {/* The search comes before the switches, so a count that changes as you type never
              moves the box you are typing in. */}
          <SearchBox
            value={state.q}
            onSettle={(q) => {
              go({ ...state, q, page: 0 })
            }}
          />
          {/* A menu, not a switch (PLAN-V40 choice 19, TBC at the look): four orders don't fit a
              phone's width side by side. 44px where a finger taps, as Ops' Order. */}
          <Select
            value={state.sort}
            onValueChange={(next) => {
              const sort = SORTS.find((one) => one === next)
              if (sort) go({ ...state, sort, page: 0 })
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={ORDER}
              className="max-sm:w-full touch:data-[size=sm]:h-11"
            >
              <SelectValue>{SORT_WORDS[state.sort]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SORTS.map((sort) => (
                <SelectItem key={sort} value={sort}>
                  {SORT_WORDS[sort]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Segmented
            size="sm"
            aria-label="Rating"
            value={state.rating ?? 'all'}
            options={[
              { value: 'all', label: withCount('All', groups?.all) },
              ...RATINGS.map((rating) => ({
                value: rating,
                label: withCount(RATING_WORDS[rating], groups?.[rating]),
              })),
            ]}
            onChange={(value) => {
              go({ ...state, rating: value === 'all' ? null : value, page: 0 })
            }}
          />
        </div>
        {state.flag ? (
          <FlagLine
            flag={state.flag}
            onClear={() => {
              go({ ...state, flag: null, page: 0 })
            }}
          />
        ) : null}
        {meSentence ? <p className="text-caption text-muted-foreground">{meSentence}</p> : null}
        {owners.error ? (
          <p className="text-caption text-muted-foreground">
            The owners couldn&apos;t be loaded, so the list shows{' '}
            {owner === ME_ID ? 'your deals' : 'these deals'}.
          </p>
        ) : null}
        {/* The switch shows the counts; a screen reader still hears them in one sentence. */}
        {!deals.error && page ? <p className="sr-only">{countsSentence(page)}</p> : null}
      </div>
      {deals.error ? (
        <ErrorState
          error={deals.error}
          context="The deals couldn't be loaded."
          onRetry={() => void deals.refetch()}
        />
      ) : (
        <DealList
          page={page}
          sort={state.sort}
          everyone={owner === EVERYONE_ID}
          pageIndex={state.page}
          onPageChange={(pageIndex) => {
            go({ ...state, page: pageIndex })
          }}
          hrefOf={(dealId) => dealHref(dealId, state, owner)}
          onOpen={openDeal}
          onIntent={startDeal}
          loading={deals.isFetching || early}
          empty={
            <Empty
              filtered={isFiltered(state)}
              sentence={page?.sentence ?? null}
              onClear={() => {
                go({ ...NO_STATE, owner: state.owner, sort: state.sort })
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
