/**
 * The Companies filter bar. It only filters the list: "Prep a call", a header button since PLAN-V36
 * T4-3, preps calls. "Search companies" (name, website, industry) is first, at the top of the list
 * and full width (on a phone, beside the Filters button), and the / key puts the cursor in it from
 * anywhere on the page but a field, a dialog or a menu, as on Call logs; it is the page's only /.
 * The search settles 300 ms after the last key, so one request goes out per pause. Under it: the
 * city, the owner, the deal and, for people with the Lead Finder tick, where the company came from.
 *
 * For people with the Research tick, one more chip: "Worth a call" (PLAN-V29 T4-2, choice 27), my
 * HubSpot companies the monthly scan picked, as My accounts lists them. A chip, as Results' "In
 * HubSpot": it is on or off, and a picked chip shows its tick.
 *
 * For everyone, one more chip: "New sign" (PLAN-V36 choice 9), the HubSpot companies with fresh
 * news the Lead Finder kept when it left them out.
 *
 * On a phone (PLAN-V10 G1), as on Results: the search and one "Filters" button, which says how
 * many filters are in use and opens the rest in a sheet that rises from the bottom.
 */
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { CompanyFacets, DealState } from '@/api/types'
import { MY_ACCOUNTS, WORTH_A_CALL, WORTH_HINT } from '@/apps/research/account-words'
import { ChipGroup, Segmented } from '@/components/motion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useDebounced } from '@/hooks/useDebounced'
import { formatNumber, pluralise } from '@/lib/format'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { activeFilterCount, type CompanyFilters, type Source } from './params'
import { NEW_SIGN, NEW_SIGN_HINT, SEARCH_COMPANIES, SEARCH_COMPANIES_LABEL } from './words'

const ANY = 'any'

const DEAL_LABELS: Record<DealState, string> = {
  open: 'Open deal',
  customer: 'Customer',
  none: 'No deal',
}

const SOURCE_LABELS: Record<Source, string> = {
  hubspot: 'In HubSpot',
  lead: 'Not in HubSpot yet',
}

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/** "/" from anywhere on the page but a field, a dialog or a menu puts the cursor in the search. */
function useSlashToSearch(input: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.defaultPrevented) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest(`${EDITABLE}, [role=dialog], [role=menu], [role=listbox]`)) return
      event.preventDefault()
      input.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [input])
}

function SearchBox({
  value,
  onSettle,
  className,
}: {
  value: string
  onSettle: (value: string) => void
  className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  useSlashToSearch(input)
  const [text, setText] = useState(value)
  const [outside, setOutside] = useState(value)
  if (value !== outside) {
    setOutside(value)
    setText(value)
  }
  const settled = useDebounced(text)
  const settle = useEffectEvent((next: string) => {
    if (next !== value) onSettle(next)
  })
  useEffect(() => {
    settle(settled)
  }, [settled])
  return (
    <div className={cn('relative', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={input}
        type="search"
        aria-label={SEARCH_COMPANIES_LABEL}
        aria-keyshortcuts="/"
        placeholder={SEARCH_COMPANIES}
        // 16px text on a touch screen or a phone, so an iPhone doesn't zoom in on focus (the
        // base rule in index.css loses to the Input's own text size).
        className="pr-10 pl-9 touch:pr-3 touch:text-body max-sm:text-body"
        value={text}
        maxLength={200}
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
      {/* The / hint, while the box is empty: typed words get the browser's own clear button. */}
      {text === '' ? (
        <Kbd
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 touch:hidden"
        >
          /
        </Kbd>
      ) : null}
    </div>
  )
}

const WORTH = 'worth'

/** "Worth a call": on or off. On a laptop the hint is read with it; a phone's sheet shows it. */
function WorthChip({
  on,
  onChange,
  hinted,
}: {
  on: boolean
  onChange: (on: boolean) => void
  hinted?: boolean
}) {
  return (
    <ChipGroup
      aria-label={MY_ACCOUNTS}
      options={[
        { value: WORTH, label: WORTH_A_CALL, description: hinted ? WORTH_HINT : undefined },
      ]}
      value={on ? [WORTH] : []}
      onChange={(value) => {
        onChange(value.includes(WORTH))
      }}
    />
  )
}

const NEW = 'new_sign'

/** "New sign": on or off, as "Worth a call". On a laptop the hint is read with it. */
function NewSignChip({
  on,
  onChange,
  hinted,
}: {
  on: boolean
  onChange: (on: boolean) => void
  hinted?: boolean
}) {
  return (
    <ChipGroup
      aria-label={NEW_SIGN}
      options={[{ value: NEW, label: NEW_SIGN, description: hinted ? NEW_SIGN_HINT : undefined }]}
      value={on ? [NEW] : []}
      onChange={(value) => {
        onChange(value.includes(NEW))
      }}
    />
  )
}

function Choice({
  label,
  anyLabel,
  value,
  options,
  onChange,
  block,
}: {
  label: string
  anyLabel: string
  value: string | null
  options: { value: string; label: string; count?: number }[]
  onChange: (value: string | null) => void
  /** In the phone's Filters sheet the choice fills its row. */
  block?: boolean
}) {
  return (
    <Select
      value={value ?? ANY}
      onValueChange={(next) => {
        onChange(next === ANY ? null : next)
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        className={cn('min-w-36 touch:h-11', block && 'w-full')}
      >
        <SelectValue placeholder={anyLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{anyLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <span className="flex w-full items-center justify-between gap-4">
              <span>{option.label}</span>
              {option.count === undefined ? null : (
                <span className="text-caption text-muted-foreground tabular-nums">
                  {formatNumber(option.count)}
                </span>
              )}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export interface FilterBarProps {
  filters: CompanyFilters
  facets: CompanyFacets | undefined
  /** True when this person sees the Lead Finder's rows (its tick). */
  leadsShown: boolean
  /** True with the Research tick: the "Worth a call" chip (PLAN-V29 T4-2). */
  worthShown: boolean
  onChange: (change: Partial<CompanyFilters>) => void
  onClear: () => void
  total: number | undefined
  trailing?: ReactNode
}

export function FilterBar({
  filters,
  facets,
  leadsShown,
  worthShown,
  onChange,
  onClear,
  total,
  trailing,
}: FilterBarProps) {
  const cities = (facets?.cities ?? []).map((item) => ({
    value: item.value,
    label: item.value,
    count: item.count,
  }))
  const owners = (facets?.owners ?? []).map((item) => ({
    value: item.value,
    label: item.value,
    count: item.count,
  }))
  // A picked owner the list no longer offers still shows as picked.
  if (filters.owner && !owners.some((item) => item.value === filters.owner)) {
    owners.unshift({ value: filters.owner, label: filters.owner, count: 0 })
  }
  const active = activeFilterCount(filters)
  const phone = useMediaQuery(PHONE)
  const counted = (
    <p className="text-caption text-muted-foreground" aria-live="polite">
      {total === undefined
        ? ' '
        : active > 0
          ? `${pluralise(total, 'company', 'companies')} match`
          : `${pluralise(total, 'company', 'companies')}`}
    </p>
  )
  if (phone) {
    return (
      <div role="search" aria-label={SEARCH_COMPANIES} className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <SearchBox
            value={filters.q}
            className="min-w-0 flex-1"
            onSettle={(q) => {
              onChange({ q })
            }}
          />
          <PhoneFilters
            filters={filters}
            cities={cities}
            owners={owners}
            leadsShown={leadsShown}
            worthShown={worthShown}
            onChange={onChange}
            onClear={onClear}
            total={total}
          />
        </div>
        {counted}
      </div>
    )
  }
  return (
    <div role="search" aria-label={SEARCH_COMPANIES} className="flex flex-col gap-2">
      <SearchBox
        value={filters.q}
        className="w-full"
        onSettle={(q) => {
          onChange({ q })
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          label="City"
          anyLabel="Any city"
          value={filters.city}
          options={cities}
          onChange={(city) => {
            onChange({ city })
          }}
        />
        <Choice
          label="Owner"
          anyLabel="Any owner"
          value={filters.owner}
          options={owners}
          onChange={(owner) => {
            onChange({ owner })
          }}
        />
        <Segmented<DealState | typeof ANY>
          size="sm"
          aria-label="Deal"
          value={filters.deal ?? ANY}
          options={[
            { value: ANY, label: 'Any deal' },
            ...(Object.keys(DEAL_LABELS) as DealState[]).map((deal) => ({
              value: deal,
              label: DEAL_LABELS[deal],
            })),
          ]}
          onChange={(deal) => {
            onChange({ deal: deal === ANY ? null : deal })
          }}
        />
        {leadsShown ? (
          <Choice
            label="Where it came from"
            anyLabel="HubSpot and leads"
            value={filters.source}
            options={(Object.keys(SOURCE_LABELS) as Source[]).map((source) => ({
              value: source,
              label: SOURCE_LABELS[source],
            }))}
            onChange={(source) => {
              onChange({ source: source as Source | null })
            }}
          />
        ) : null}
        {worthShown ? (
          <WorthChip
            on={filters.worthACall}
            hinted
            onChange={(worthACall) => {
              onChange({ worthACall })
            }}
          />
        ) : null}
        <NewSignChip
          on={filters.newSign}
          hinted
          onChange={(newSign) => {
            onChange({ newSign })
          }}
        />
        {active > 0 ? (
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            <X aria-hidden="true" />
            Clear filters
          </Button>
        ) : null}
        {trailing ? <div className="ml-auto flex items-center gap-2">{trailing}</div> : null}
      </div>
      {counted}
    </div>
  )
}

interface Option {
  value: string
  label: string
  count?: number
}

/** One filter in the phone's sheet: its name above, the choice filling the row. */
function SheetChoice(props: Parameters<typeof Choice>[0]) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-ui font-semibold text-foreground">{props.label}</span>
      <Choice {...props} block />
    </div>
  )
}

/** On a phone: one "Filters" button, and every filter in a sheet that rises from the bottom. */
function PhoneFilters({
  filters,
  cities,
  owners,
  leadsShown,
  worthShown,
  onChange,
  onClear,
  total,
}: {
  filters: CompanyFilters
  cities: Option[]
  owners: Option[]
  leadsShown: boolean
  worthShown: boolean
  onChange: (change: Partial<CompanyFilters>) => void
  onClear: () => void
  total: number | undefined
}) {
  const [open, setOpen] = useState(false)
  const inSheet =
    [filters.city, filters.owner, filters.deal, filters.source].filter((value) => value !== null)
      .length +
    (filters.worthACall ? 1 : 0) +
    (filters.newSign ? 1 : 0)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          // The number alone would read as "Filters 2", so the name says what it counts.
          aria-label={inSheet > 0 ? `Filters, ${String(inSheet)} in use` : 'Filters'}
        >
          <SlidersHorizontal aria-hidden="true" />
          Filters
          {inSheet > 0 ? (
            <Badge variant="outline" aria-hidden="true">
              {inSheet}
            </Badge>
          ) : null}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-lg">
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>The list changes as you choose.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-5 px-4 pb-4">
          <SheetChoice
            label="City"
            anyLabel="Any city"
            value={filters.city}
            options={cities}
            onChange={(city) => {
              onChange({ city })
            }}
          />
          <SheetChoice
            label="Owner"
            anyLabel="Any owner"
            value={filters.owner}
            options={owners}
            onChange={(owner) => {
              onChange({ owner })
            }}
          />
          <SheetChoice
            label="Deal"
            anyLabel="Any deal"
            value={filters.deal}
            options={(Object.keys(DEAL_LABELS) as DealState[]).map((deal) => ({
              value: deal,
              label: DEAL_LABELS[deal],
            }))}
            onChange={(deal) => {
              onChange({ deal: deal as DealState | null })
            }}
          />
          {leadsShown ? (
            <SheetChoice
              label="Where it came from"
              anyLabel="HubSpot and leads"
              value={filters.source}
              options={(Object.keys(SOURCE_LABELS) as Source[]).map((source) => ({
                value: source,
                label: SOURCE_LABELS[source],
              }))}
              onChange={(source) => {
                onChange({ source: source as Source | null })
              }}
            />
          ) : null}
          {worthShown ? (
            <div className="flex flex-col items-start gap-1.5">
              <WorthChip
                on={filters.worthACall}
                onChange={(worthACall) => {
                  onChange({ worthACall })
                }}
              />
              <p className="text-caption text-muted-foreground">{WORTH_HINT}</p>
            </div>
          ) : null}
          <div className="flex flex-col items-start gap-1.5">
            <NewSignChip
              on={filters.newSign}
              onChange={(newSign) => {
                onChange({ newSign })
              }}
            />
            <p className="text-caption text-muted-foreground">{NEW_SIGN_HINT}</p>
          </div>
        </div>
        <SheetFooter className="sticky bottom-0 mt-auto flex-row justify-between border-t bg-popover pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button type="button" variant="ghost" onClick={onClear}>
            <X aria-hidden="true" />
            Clear all
          </Button>
          <Button
            type="button"
            onClick={() => {
              setOpen(false)
            }}
          >
            {total === undefined
              ? 'Show the companies'
              : `Show ${pluralise(total, 'company', 'companies')}`}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
