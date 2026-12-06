/**
 * The Companies card on Home (the "bento" Home, 11 Nov; titled Relationships, with a handshake,
 * from 17 Nov 2026 until PLAN-V22 T2-1 took the group apart): how many companies we have and how
 * fresh the HubSpot copy is, and the calls I prepped today. Call logs' quick buttons ("7 calls to
 * confirm", "2 need a look") moved to the Assistant's own card (PLAN-V22 T2-3, choice 5), and the
 * card shows only to a person who sees Companies.
 *
 * The count asks for the Companies page's own first page (the same request), so opening Companies
 * from here shows the list at once. A call prepped today opens that company.
 *
 * The box to find a company is one of Home's quick actions since PLAN-V31 T3-2 (choice 25), so it
 * sits above the cards, and Home has it once (`FindCompany`, here). On the phone Home it is in a
 * sheet that its square opens (PLAN-V33 T5-2, choice 34).
 */
import { ArrowRight, Building2, Search } from 'lucide-react'
import { useId, useState, type FormEvent, type RefObject } from 'react'
import { Link, useNavigate } from 'react-router'
import { useCompanies, useHubSpotSyncs, useTodayPreps } from '@/api/hooks'
import type { PrepChip } from '@/api/types'
import { useCan } from '@/auth/can'
// By its own file: this card is in the first visit, and the sheet's index would split it.
import { useLeaveSheet } from '@/components/bottom-sheet/leave'
// By its own file: this card is in the first visit (see the kit's index.ts).
import { RollingNumber } from '@/components/motion/rolling-number'
import { PendingText } from '@/components/skeletons'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatRelative } from '@/lib/format'
import { cn } from '@/lib/utils'
import { TONE_CLASSES } from '@/shell/tone'
import { FIND_A_COMPANY, FIND_A_COMPANY_LABEL } from './home-words'
import { HOME_COMPANIES } from './prefetch'

const TITLE_ID = 'home-companies'

/** "copied from HubSpot 2 hours ago", or how a running sync is going. */
function useCopyWords(): string | null {
  const syncs = useHubSpotSyncs()
  const list = syncs.data ?? []
  if (list.some((sync) => sync.status === 'running')) return 'A HubSpot sync is running now.'
  const last = list.find((sync) => sync.status === 'done')
  if (last?.finished_at) return `Copied from HubSpot ${formatRelative(last.finished_at)}.`
  return syncs.isSuccess ? 'Not copied from HubSpot yet.' : null
}

function Count() {
  const companies = useCompanies(HOME_COMPANIES)
  const copy = useCopyWords()
  if (companies.isPending) return <PendingText className="h-9 w-32" />
  if (companies.isError) {
    return <p className="text-ui text-muted-foreground">Can't load the companies right now.</p>
  }
  const { total, leads_shown: withLeads } = companies.data
  return (
    <div className="flex flex-col gap-1">
      <p className="text-display font-semibold text-foreground">
        <RollingNumber value={total} />
      </p>
      <p className="text-ui text-muted-foreground">
        {withLeads
          ? "clients and prospects, with the Lead Finder's leads"
          : 'clients and prospects'}
        {copy ? (
          <>
            <br />
            {copy}
          </>
        ) : null}
      </p>
    </div>
  )
}

/**
 * The box, among Home's quick actions (PLAN-V31 T3-2): Enter opens Companies with the name in its
 * search. Its width follows Home's quick actions: the whole column beside "Needs you today", or a
 * fixed width in their row. On the phone Home it is in a sheet (PLAN-V33 T5-2): `focusRef` puts the
 * focus in its field as the sheet opens, and the sheet closes before Companies opens.
 */
export function FindCompany({ focusRef }: { focusRef?: RefObject<HTMLInputElement | null> }) {
  const navigate = useNavigate()
  const leave = useLeaveSheet()
  const inputId = useId()
  const [text, setText] = useState('')
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const q = text.trim()
    const to = q ? `/companies?${new URLSearchParams({ q }).toString()}` : '/companies'
    // In a sheet, the sheet and its step in the history go first, so Back comes back to Home.
    leave(() => {
      void navigate(to)
    })
  }
  return (
    <form
      role="search"
      aria-label={FIND_A_COMPANY}
      onSubmit={onSubmit}
      className="flex w-full max-w-sm flex-col gap-1.5 @xl:w-80"
    >
      <label htmlFor={inputId} className="text-caption text-muted-foreground">
        {FIND_A_COMPANY_LABEL}
      </label>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={focusRef}
          id={inputId}
          type="search"
          value={text}
          placeholder="Company name"
          autoComplete="off"
          enterKeyHint="search"
          onChange={(event) => {
            setText(event.target.value)
          }}
          className="pl-9"
        />
      </div>
    </form>
  )
}

function chipName(chip: PrepChip): string {
  return chip.person_name ? `${chip.person_name}, ${chip.company_name}` : chip.company_name
}

/** The calls I prepped today, newest first. */
function Today({ linkToCompany }: { linkToCompany: boolean }) {
  const preps = useTodayPreps()
  if (preps.isPending || preps.isError) return null
  const chips = preps.data
  if (chips.length === 0) {
    return <p className="font-serif text-ui text-muted-foreground">No calls prepped today.</p>
  }
  return (
    <section aria-labelledby="home-preps" className="flex flex-col gap-1.5">
      <h3 id="home-preps" className="text-caption text-muted-foreground">
        Prepped today
      </h3>
      <ul className="flex flex-wrap gap-1.5">
        {chips.slice(0, 4).map((chip) => (
          <li key={chip.id}>
            {linkToCompany ? (
              <Link
                to={`/companies?${new URLSearchParams({ company: chip.company_key }).toString()}`}
                className="inline-flex max-w-56 items-center rounded-md border px-2 py-1 text-caption text-foreground transition-colors duration-150 hover:bg-muted"
              >
                <span className="truncate">{chipName(chip)}</span>
              </Link>
            ) : (
              <span className="inline-flex max-w-56 items-center rounded-md border px-2 py-1 text-caption text-foreground">
                <span className="truncate">{chipName(chip)}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function CompaniesHomeCard() {
  const canCompanies = useCan('companies.companies')
  const canPrep = useCan('companies.call_prep')
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="h-full gap-5">
      <div className="flex items-center gap-3 px-6">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg',
            TONE_CLASSES.companies.tile,
          )}
        >
          <Building2 className="size-5" />
        </span>
        <h2 id={TITLE_ID} className="flex-1 text-section font-semibold text-foreground">
          Companies
        </h2>
        {canCompanies ? (
          <Link
            to="/companies"
            aria-label="Open Companies"
            className="inline-flex shrink-0 items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline"
          >
            Open
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        ) : null}
      </div>
      <div className="flex flex-col gap-5 px-6">
        {canCompanies ? <Count /> : null}
        {canPrep ? <Today linkToCompany={canCompanies} /> : null}
      </div>
    </Card>
  )
}
