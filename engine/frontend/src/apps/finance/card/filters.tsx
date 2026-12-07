/**
 * The line list's filters (PLAN-V35 T3-4): each one is in the address by the server's own name
 * (`./address.ts`), so Today's and Reporting's links open the lines their number counted.
 *
 * - **The step** as chips (To code, Coded, Exported). None picked is every step, and says so.
 * - **The order** beside it: oldest first, newest first or biggest first.
 * - **Find in the description** waits for a pause in the typing, then goes to the address.
 * - **Pick lists** for the suggestion (Sure, One question, No suggestion), the account, the card
 *   holder and the receipt. The accounts are the list that can be picked from; the card holders
 *   are the ones the matching lines have. A value a link asks for that neither list has still
 *   shows, by its own text, so it can be seen and taken off.
 * - **One statement only** comes from the statement's own button: it shows as a note with a way
 *   off.
 */
import { Search, X } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useState } from 'react'
import { useCardAccounts, type CardLines, type CardLineStatus } from '@/api/hooks/finance-card'
import { ChipGroup, Segmented } from '@/components/motion'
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
import {
  CARD_SORTS,
  CARD_STATUSES,
  RECEIPT_FILTERS,
  SEARCH_MAX,
  SUGGESTION_FILTERS,
  type CardAddress,
  type CardSort,
  type ReceiptFilter,
  type SuggestionFilter,
} from './address'
import {
  ACCOUNT_LABEL,
  accountWords,
  ANY_ACCOUNT,
  ANY_RECEIPT,
  ANY_SUGGESTION,
  EVERY_STEP,
  EVERYONE,
  FILTERS,
  HOLDER_LABEL,
  ONE_STATEMENT,
  onlyStatement,
  ORDER_LABEL,
  ORDER_WORDS,
  RECEIPT_LABEL,
  RECEIPT_WORDS,
  REMOVE_FILTER,
  SEARCH_HINT,
  SEARCH_LABEL,
  STATUS_WORDS,
  STEP_LABEL,
  SUGGESTION_LABEL,
  SUGGESTION_WORDS,
} from './words'

/** A select's value for "no filter": a select can't hold an empty one. */
const ALL = 'all'

const STEP_OPTIONS: readonly { value: CardLineStatus; label: string }[] = CARD_STATUSES.map(
  (status) => ({ value: status, label: STATUS_WORDS[status] }),
)

const ORDER_OPTIONS: readonly { value: CardSort; label: string }[] = CARD_SORTS.map((sort) => ({
  value: sort,
  label: ORDER_WORDS[sort],
}))

function FilterSelect({
  label,
  value,
  options,
  none,
  disabled = false,
  onChange,
}: {
  label: string
  value: string | null
  options: readonly { value: string; label: string }[]
  /** The words for no filter, first in the list. */
  none: string
  disabled?: boolean
  onChange: (value: string | null) => void
}) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-caption font-semibold text-muted-foreground">
        {label}
      </label>
      <Select
        value={value ?? ALL}
        disabled={disabled}
        onValueChange={(next) => {
          onChange(next === ALL ? null : next)
        }}
      >
        <SelectTrigger id={id} className="w-full touch:h-11">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{none}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** The words to find, sent to the address once the typing pauses. */
function SearchBox({ value, onSettle }: { value: string; onSettle: (value: string) => void }) {
  const id = useId()
  const [text, setText] = useState(value)
  const [outside, setOutside] = useState(value)
  // The address changed under the box (Back, "Show all lines"): it shows the address's words.
  if (value !== outside) {
    setOutside(value)
    setText(value)
  }
  const settled = useDebounced(text, 250)
  const settle = useEffectEvent((next: string) => {
    if (next.trim() !== value) onSettle(next.trim())
  })
  useEffect(() => {
    settle(settled)
  }, [settled])
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-caption font-semibold text-muted-foreground">
        {SEARCH_LABEL}
      </label>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={id}
          type="search"
          placeholder={SEARCH_HINT}
          // 16px text on a touch screen, so an iPhone doesn't zoom in on focus.
          className="pl-8 touch:h-11 touch:pl-9 touch:text-body max-sm:text-body"
          value={text}
          maxLength={SEARCH_MAX}
          onChange={(event) => {
            setText(event.target.value)
          }}
        />
      </div>
    </div>
  )
}

export interface CardFiltersProps {
  address: CardAddress
  /** The page of lines on screen, for the card holders its filters match. */
  page: CardLines | undefined
  /** The picked statement's name, when the month's statements are known. */
  statementLabel: string | null
  onFilter: (next: Partial<CardAddress>) => void
}

export function CardFilters({ address, page, statementLabel, onFilter }: CardFiltersProps) {
  const stepsId = useId()
  const orderId = useId()
  const accounts = useCardAccounts().data?.items ?? []

  const codes = accounts.map((account) => ({ value: account.code, label: accountWords(account) }))
  if (address.account !== null && !codes.some((one) => one.value === address.account)) {
    // An account switched off since: its name from a line on the page, else its code.
    const named = page?.items.find((line) => line.account?.code === address.account)?.account
    codes.unshift({
      value: address.account,
      label: named ? accountWords(named) : address.account,
    })
  }
  const holders = (page?.card_holders ?? []).map((name) => ({ value: name, label: name }))
  if (address.cardHolder !== null && !holders.some((one) => one.value === address.cardHolder)) {
    holders.unshift({ value: address.cardHolder, label: address.cardHolder })
  }

  return (
    <section aria-label={FILTERS} data-slot="card-filters" className="flex flex-col gap-4">
      {/* The steps and the order share a row on a laptop, so the list starts sooner. */}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span id={stepsId} className="text-caption font-semibold text-muted-foreground">
            {STEP_LABEL}
          </span>
          <ChipGroup
            aria-labelledby={stepsId}
            options={STEP_OPTIONS}
            value={address.statuses}
            onChange={(statuses) => {
              onFilter({ statuses })
            }}
          />
          {address.statuses.length === 0 ? (
            <p className="text-caption text-muted-foreground">{EVERY_STEP}</p>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span id={orderId} className="text-caption font-semibold text-muted-foreground">
            {ORDER_LABEL}
          </span>
          <Segmented<CardSort>
            aria-labelledby={orderId}
            size="sm"
            options={ORDER_OPTIONS}
            value={address.sort}
            onChange={(sort) => {
              onFilter({ sort })
            }}
          />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <SearchBox
          value={address.q}
          onSettle={(q) => {
            onFilter({ q })
          }}
        />
        <FilterSelect
          label={SUGGESTION_LABEL}
          value={address.suggestion}
          none={ANY_SUGGESTION}
          options={SUGGESTION_FILTERS.map((one) => ({ value: one, label: SUGGESTION_WORDS[one] }))}
          onChange={(suggestion) => {
            onFilter({ suggestion: suggestion as SuggestionFilter | null })
          }}
        />
        <FilterSelect
          label={ACCOUNT_LABEL}
          value={address.account}
          none={ANY_ACCOUNT}
          options={codes}
          onChange={(account) => {
            onFilter({ account })
          }}
        />
        <FilterSelect
          label={HOLDER_LABEL}
          value={address.cardHolder}
          none={EVERYONE}
          options={holders}
          disabled={!page && address.cardHolder === null}
          onChange={(cardHolder) => {
            onFilter({ cardHolder })
          }}
        />
        <FilterSelect
          label={RECEIPT_LABEL}
          value={address.receipt}
          none={ANY_RECEIPT}
          options={RECEIPT_FILTERS.map((one) => ({ value: one, label: RECEIPT_WORDS[one] }))}
          onChange={(receipt) => {
            onFilter({ receipt: receipt as ReceiptFilter | null })
          }}
        />
      </div>
      {address.statement !== null ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="filter-note"
            className="h-auto min-h-8 max-w-full py-1 whitespace-normal touch:min-h-11"
            aria-label={`${REMOVE_FILTER}: ${onlyStatement(statementLabel ?? ONE_STATEMENT)}`}
            onClick={() => {
              onFilter({ statement: null })
            }}
          >
            <span className="min-w-0 text-left break-words">
              {onlyStatement(statementLabel ?? ONE_STATEMENT)}
            </span>
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </section>
  )
}
