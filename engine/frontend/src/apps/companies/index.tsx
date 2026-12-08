/**
 * Companies (PLAN-V10 B4): every client and prospect in the HubSpot copy, and, for people with
 * the Lead Finder tick, its good leads that aren't in HubSpot yet.
 *
 * - "Prep a call" (PLAN-V36 T4-3, choice 16), a header button by "Sync with HubSpot" (on a phone,
 *   full width under the title), opens "Who are you calling?" in a dialog (`prep-box.tsx`), with a
 *   one-time hint that it moved there. "Search companies", at the top of the list, only filters
 *   it, and takes the / key (`filter-bar.tsx`).
 * - A search that finds no company but matches a person offers that person's prep: 'No company
 *   matches "Jo Sample". Prep a call with Jo Sample?' (needs the Call prep tick).
 * - The filters, sort, page and the open company live in the address (`params.ts`), so a link or
 *   Back shows the same list.
 * - "Prep" on every row (or P on the active row) opens call prep in a narrow panel on the right.
 *   The list stays usable beside it, so the next row's Prep switches the panel to that company.
 * - With call notes on (PLAN-V17 T3-5), L on the active row opens the panel straight into Log
 *   call's note view, for the person the panel is on if it is that company already. "Log call" on
 *   the company's record does the same, and asks who the call was with.
 * - A click on a row opens the company's record in a dialog in the middle. J and K move through
 *   the rows, Enter opens the active one and Esc closes what is open. A pointer resting on a row,
 *   or focus moving to it, loads the company first, so both open filled.
 * - One at a time: opening the company closes call prep, and "Prep a call" in the company's
 *   dialog closes the dialog first.
 * - On a phone (PLAN-V10 G1) the list is cards (`company-cards.tsx`) and the filters sit behind one
 *   Filters button.
 * - With the Research tick, "Worth a call" keeps my companies picked this month (PLAN-V29 T4-2).
 *   When none is, the empty list points to My accounts, which says why.
 */
import type { OnChangeFn, SortingState } from '@tanstack/react-table'
import { Building2, PhoneCall } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { companyQueryOptions, useCompanies, useCompanyFacets, useCompanySearch } from '@/api/hooks'
import { useCallNoteOptions } from '@/api/hooks/call-notes'
import type { CompanyDetail, CompanyPerson, CompanyRow, CompanySearch } from '@/api/types'
import { OPEN_MY_ACCOUNTS, WORTH_EMPTY, WORTH_EMPTY_WHY } from '@/apps/research/account-words'
import { ACCOUNTS_HREF } from '@/apps/research/params'
import { useCan, useCanWrite } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { DataTable, DensityToggle } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { melbourneDate } from '@/lib/format'
import { PHONE, REDUCED_MOTION, useMediaQuery } from '@/lib/use-media-query'
import { sparing } from '@/shell/preload'
import { companyColumns } from './columns'
import { CompanyCards } from './company-cards'
import { CompanyDialog } from './company-dialog'
import { FilterBar } from './filter-bar'
import { prepCallButton } from './focus'
import { HubSpotSync } from './hubspot-sync'
import {
  activeFilterCount,
  FIRST_ORDER,
  listQuery,
  NO_FILTERS,
  PAGE_SIZE,
  readCompanies,
  SORT_KEYS,
  withAccess,
  writeCompanies,
  type CompaniesState,
  type CompanyFilters,
} from './params'
import { PrepCall, type PrepTarget } from './prep-box'
import { PrepSheet } from './prep-sheet'
import {
  NEW_SIGN_EMPTY,
  NEW_SIGN_EMPTY_WHY,
  noCompanyMatches,
  prepCallWith,
  prepCallWithQuestion,
} from './words'

const COMPACT_KEY = 'companies.compact'

function savedCompact(): boolean {
  try {
    return window.localStorage.getItem(COMPACT_KEY) === 'true'
  } catch {
    return false
  }
}

function saveCompact(compact: boolean): void {
  try {
    window.localStorage.setItem(COMPACT_KEY, String(compact))
  } catch {
    // A browser that blocks storage just forgets the choice.
  }
}

type FoundPerson = CompanySearch['people'][number]

/**
 * The person a search that found no company is about: one with a company to prep, the one whose
 * name is what was typed first, else the first.
 */
function personOf(people: readonly FoundPerson[] | undefined, typed: string): FoundPerson | null {
  const callable = (people ?? []).filter((person) => person.company_key)
  const exact = callable.find((person) => person.name.toLowerCase() === typed.toLowerCase())
  return exact ?? callable[0] ?? null
}

function Empty({
  filters,
  onClear,
  person,
  onPrepPerson,
}: {
  filters: CompanyFilters
  onClear: () => void
  /** A person the search matches, when no company does (PLAN-V36 T4-3). */
  person?: FoundPerson | null
  /** `from` is the offer's button, where focus comes back as the call prep closes. */
  onPrepPerson?: (person: FoundPerson, from: HTMLElement) => void
}) {
  const filtered = activeFilterCount(filters)
  const typed = filters.q.trim()
  if (person && onPrepPerson && typed !== '') {
    return (
      <EmptyState
        title={noCompanyMatches(typed)}
        description={prepCallWithQuestion(person.name)}
        headingLevel={3}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={(event) => {
                onPrepPerson(person, event.currentTarget)
              }}
            >
              <PhoneCall aria-hidden="true" />
              {prepCallWith(person.name)}
            </Button>
            {filtered > 1 ? (
              <Button type="button" variant="ghost" onClick={onClear}>
                Clear filters
              </Button>
            ) : null}
          </div>
        }
      />
    )
  }
  // "Worth a call" alone: none of my companies is picked, and My accounts says why (no HubSpot
  // user, the scan is off or hasn't run). With other filters too, they may be why.
  // "New sign" alone: no company has one yet, and this says how one gets it.
  if (filters.newSign && filtered === 1) {
    return <EmptyState title={NEW_SIGN_EMPTY} description={NEW_SIGN_EMPTY_WHY} headingLevel={3} />
  }
  if (filters.worthACall && filtered === 1) {
    return (
      <EmptyState
        title={WORTH_EMPTY}
        description={WORTH_EMPTY_WHY}
        headingLevel={3}
        action={
          <Button asChild variant="outline">
            <Link to={ACCOUNTS_HREF}>{OPEN_MY_ACCOUNTS}</Link>
          </Button>
        }
      />
    )
  }
  return filtered > 0 ? (
    <EmptyState
      title="No companies match these filters."
      description="Clear a filter or two to see more."
      headingLevel={3}
      action={
        <Button type="button" variant="outline" onClick={onClear}>
          Clear filters
        </Button>
      }
    />
  ) : (
    <EmptyState
      title="No companies yet."
      description="The list fills from the HubSpot copy, which syncs every morning at 6:00."
      headingLevel={3}
    />
  )
}

function CompaniesContent() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const canPrep = useCan('companies.call_prep')
  const canLogNotes = useCanWrite('companies.call_logs')
  const canResearch = useCan('companies.research')
  // "Worth a call" only with the Research tick, as the prefetch asks (PLAN-V29 T4-2).
  const state = withAccess(readCompanies(params), canResearch)
  const [compact, setCompact] = useState(savedCompact)
  const [active, setActive] = useState<string | null>(null)
  const [prep, setPrep] = useState<PrepTarget | null>(null)
  // The "Prep a call with …" offer that opened the panel, if it did: focus comes back to it.
  const [offer, setOffer] = useState<HTMLElement | null>(null)
  const queryClient = useQueryClient()
  // A phone gets cards instead of the table (PLAN-V10 G1).
  const phone = useMediaQuery(PHONE)
  const listTop = useRef<HTMLDivElement>(null)
  const today = melbourneDate()

  const go = (next: CompaniesState): void => {
    setParams(writeCompanies(next), { replace: true, preventScrollReset: true })
  }
  const changeFilters = (change: Partial<CompanyFilters>): void => {
    go({ ...state, filters: { ...state.filters, ...change }, page: 0 })
  }
  const clearFilters = (): void => {
    go({ ...state, filters: NO_FILTERS, page: 0 })
  }
  // A pointer resting on a row, or focus moving to it: what Prep and the dialog show starts loading.
  const startCompany = (key: string): void => {
    if (!sparing()) {
      void queryClient.prefetchQuery(companyQueryOptions(key))
    }
  }
  const openCompany = useCallback(
    (key: string): void => {
      setActive(key)
      setPrep(null)
      go({ ...state, company: key })
    },
    // `go` only wraps setParams, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state],
  )
  const closeCompany = (): void => {
    if (state.company !== null) {
      go({ ...state, company: null })
    }
  }
  // The full page opens after the list has dropped the dialog from its address, so Back returns to
  // the list as it was.
  const openFullPage = (key: string): void => {
    void (async () => {
      await navigate(
        { search: writeCompanies({ ...state, company: null }).toString() },
        { replace: true, preventScrollReset: true },
      )
      await navigate(`/companies/${encodeURIComponent(key)}`)
    })()
  }
  // "Prep" on a row, or P: the company, nobody picked yet. The row becomes the active one.
  const prepRow = useCallback((row: CompanyRow): void => {
    setOffer(null)
    setActive(row.key)
    setPrep({ companyKey: row.key, companyName: row.name, person: null })
  }, [])
  // A pick in "Prep a call": focus comes back to that button.
  const pickPrep = (target: PrepTarget): void => {
    setOffer(null)
    setPrep(target)
  }
  // "Prep a call" in the company's dialog: the dialog closes first.
  const prepCall = (company: CompanyDetail, person: CompanyPerson | null): void => {
    setOffer(null)
    closeCompany()
    setPrep({
      companyKey: company.key,
      companyName: company.name,
      person: person ? { id: person.id, name: person.name, title: person.title } : null,
    })
  }
  // L on a row: the note view. A panel already on that company keeps its person (and prep).
  const logRow = useCallback((row: CompanyRow): void => {
    setOffer(null)
    setActive(row.key)
    setPrep((current) =>
      current?.companyKey === row.key
        ? { ...current, note: true }
        : { companyKey: row.key, companyName: row.name, person: null, note: true },
    )
  }, [])
  // "Log call" in the company's dialog: the dialog closes first, and the view asks who.
  const logCall = (company: CompanyDetail): void => {
    setOffer(null)
    closeCompany()
    setPrep({ companyKey: company.key, companyName: company.name, person: null, note: true })
  }
  const notesOn = useCallNoteOptions(canLogNotes).data?.enabled === true && canLogNotes

  const companies = useCompanies(listQuery(state))
  const facets = useCompanyFacets()
  const page = companies.data
  // No company matches what was typed: is it a person? The prep box's search, asked only then,
  // and never on an earlier search's empty page kept while this one loads.
  const typed = state.filters.q.trim()
  const askPeople =
    canPrep &&
    typed.length >= 2 &&
    page !== undefined &&
    page.total === 0 &&
    !companies.isPlaceholderData
  const peopleSearch = useCompanySearch(askPeople ? typed : '')
  // Never an earlier search's person for what is typed now.
  const person =
    askPeople && !peopleSearch.isPlaceholderData ? personOf(peopleSearch.data?.people, typed) : null
  const prepPerson = (found: FoundPerson, from: HTMLElement): void => {
    setOffer(from)
    setPrep({
      companyKey: found.company_key ?? '',
      companyName: found.company_name ?? 'Unknown company',
      person: { id: found.id, name: found.name, title: found.title },
    })
  }
  const empty = (
    <Empty
      filters={state.filters}
      onClear={clearFilters}
      person={person}
      onPrepPerson={canPrep ? prepPerson : undefined}
    />
  )
  const leadsShown = page?.leads_shown ?? facets.data?.leads_shown ?? false
  // "Prep" at the end of each name, and "Open in HubSpot" at the end of a row (PLAN-V13 T2-8).
  const columns = useMemo(
    () =>
      companyColumns({
        leadsShown,
        handlers: { onPrep: canPrep ? prepRow : undefined, onOpen: openCompany },
      }),
    [leadsShown, canPrep, prepRow, openCompany],
  )
  const rows = page?.items
  // P on the active row: the same as its Prep button. L (call notes on): Log call for it.
  const rowLetters = useMemo(() => {
    const onRow = (open: (row: CompanyRow) => void) => (key: string) => {
      const row = rows?.find((item) => item.key === key)
      if (row) open(row)
    }
    const letters: Record<string, (key: string) => void> = {}
    if (canPrep) letters.p = onRow(prepRow)
    if (notesOn) letters.l = onRow(logRow)
    return letters
  }, [rows, canPrep, prepRow, logRow, notesOn])
  const activeRow = state.company ?? active

  const sorting: SortingState = [{ id: state.sort, desc: state.order === 'desc' }]
  const onSortingChange: OnChangeFn<SortingState> = (updater) => {
    const next = typeof updater === 'function' ? updater(sorting) : updater
    const key = SORT_KEYS.find((item) => item === next[0]?.id)
    if (!key) return
    const order = key === state.sort ? (state.order === 'desc' ? 'asc' : 'desc') : FIRST_ORDER[key]
    go({ ...state, sort: key, order, page: 0 })
  }

  return (
    <>
      <PageHeader
        icon={Building2}
        tone="companies"
        title="Companies"
        description={
          phone
            ? undefined
            : 'Every client and prospect in HubSpot. Open one to see what we know, or prep a call before you ring.'
        }
        actions={
          <>
            <HubSpotSync />
            {canPrep && !phone ? <PrepCall onPick={pickPrep} /> : null}
          </>
        }
      />
      {canPrep && phone ? <PrepCall block onPick={pickPrep} /> : null}
      <FilterBar
        filters={state.filters}
        facets={facets.data}
        leadsShown={leadsShown}
        worthShown={canResearch}
        onChange={changeFilters}
        onClear={clearFilters}
        total={page?.total}
        trailing={
          <DensityToggle
            compact={compact}
            onCompactChange={(next) => {
              setCompact(next)
              saveCompact(next)
            }}
          />
        }
      />
      {companies.error ? (
        <ErrorState
          error={companies.error}
          context="The companies couldn't be loaded."
          onRetry={() => void companies.refetch()}
        />
      ) : phone ? (
        <div ref={listTop} className="scroll-mt-32">
          <CompanyCards
            rows={page?.items}
            total={page?.total ?? 0}
            pageIndex={state.page}
            pageSize={PAGE_SIZE}
            loading={companies.isFetching}
            leadsShown={leadsShown}
            activeKey={activeRow}
            today={today}
            onOpen={openCompany}
            onIntent={startCompany}
            onPrep={canPrep ? prepRow : undefined}
            onPageChange={(pageIndex) => {
              go({ ...state, page: pageIndex })
              listTop.current?.scrollIntoView({
                block: 'start',
                behavior: window.matchMedia(REDUCED_MOTION).matches ? 'auto' : 'smooth',
              })
            }}
            empty={empty}
          />
        </div>
      ) : (
        <div
          onFocusCapture={(event) => {
            const row = (event.target as Element).closest<HTMLElement>('[data-row-id]')
            if (row?.dataset.rowId) startCompany(row.dataset.rowId)
          }}
        >
          <DataTable
            label="Companies"
            columns={columns}
            data={page?.items ?? []}
            getRowId={(row) => row.key}
            sorting={sorting}
            onSortingChange={onSortingChange}
            page={{ pageIndex: state.page, pageSize: PAGE_SIZE, total: page?.total ?? 0 }}
            onPageChange={(pageIndex) => {
              go({ ...state, page: pageIndex })
            }}
            compact={compact}
            activeRowId={activeRow}
            onActiveRowChange={(key) => {
              setActive(key)
              startCompany(key)
            }}
            onOpenRow={openCompany}
            onRowIntent={startCompany}
            onEscape={closeCompany}
            rowLetters={rowLetters}
            loading={companies.isFetching}
            empty={empty}
          />
        </div>
      )}
      <CompanyDialog
        companyKey={state.company}
        onClose={closeCompany}
        onOpenFullPage={openFullPage}
        onPrep={canPrep ? prepCall : undefined}
        onLogCall={canLogNotes ? logCall : undefined}
        rows={page?.items}
      />
      <PrepSheet
        target={prep}
        onClose={() => {
          setPrep(null)
        }}
        onChangeTarget={setPrep}
        onOpenCompany={(key) => {
          setPrep(null)
          openCompany(key)
        }}
        returnFocusTo={() => (offer?.isConnected ? offer : prepCallButton())}
      />
    </>
  )
}

export default function CompaniesPage() {
  return (
    <FeatureGuard feature="companies.companies" page="Companies">
      <CompaniesContent />
    </FeatureGuard>
  )
}
