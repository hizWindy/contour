/**
 * The Jobs list's filters (PLAN-V35 T4-3). Each one is in the address (`params.ts`), so a link
 * from Reporting or Today opens the same list, and a copied link shows it again.
 *
 * - **The search comes first,** so a control that changes width never moves the box being typed
 *   in. It waits 250ms after the last key (DESIGN.md "Lists").
 * - **All, Open, Done** is one switch. **Late, On time, Over budget, Variations waiting** are
 *   chips: Late and On time can't both be on, as no job is both.
 * - **Stage** takes more than one. **Project manager** is one person, or "No project manager yet".
 * - **A filter with no control here** (a handover range, one client, "within budget") comes only
 *   from a link. It shows as one line, with "Show all jobs" to let it go.
 * - **"Show deleted"** is an Admin's switch: the server gives deleted jobs to nobody else.
 */
import { Search } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useState } from 'react'
import type { JobPerson, JobStageOut } from '@/api/hooks/ops'
import { ChipGroup, Segmented } from '@/components/motion'
import { PickList } from '@/components/pick-list'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useDebounced } from '@/hooks/useDebounced'
import { cn } from '@/lib/utils'
import {
  cleared,
  hasExtras,
  isFiltered,
  MAX_TEXT,
  SORTS,
  withoutExtras,
  type JobsState,
} from './params'
import {
  ANY_MANAGER,
  CLEAR_FILTERS,
  extraFilterWords,
  FILTER_LABEL,
  FLAGS_LABEL,
  LATE,
  MANAGER_FILTER,
  ON_TIME,
  OPEN_LABEL,
  OPEN_WORDS,
  ORDER_LABEL,
  OVER_BUDGET,
  SEARCH_LABEL,
  SEARCH_PLACEHOLDER,
  SHOW_ALL_JOBS,
  SHOW_DELETED,
  SORT_WORDS,
  STAGE_FILTER,
  STAGE_ORDER,
  STAGE_WORDS,
  UNASSIGNED,
  VARIATIONS_WAITING,
} from './words'

function SearchBox({ value, onSettle }: { value: string; onSettle: (value: string) => void }) {
  const [text, setText] = useState(value)
  const [outside, setOutside] = useState(value)
  // The address changed under the box (Back, Clear filters): it shows the address's words.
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
        aria-label={SEARCH_LABEL}
        placeholder={SEARCH_PLACEHOLDER}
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

type OpenChoice = keyof typeof OPEN_WORDS
type Flag = 'late' | 'on_time' | 'over_budget' | 'variations'

/**
 * A small pick list is 40px tall on a touch screen by itself. Here it is a filter a finger taps,
 * so it is 44px, as the search field and the buttons beside it are (DESIGN.md, "Touch").
 */
const TAP_HEIGHT = 'touch:data-[size=sm]:h-11'

const ANY = 'any'
const NOBODY = 'nobody'

function flagsOf(state: JobsState): Flag[] {
  const flags: Flag[] = []
  if (state.late === true) flags.push('late')
  if (state.late === false) flags.push('on_time')
  if (state.overBudget === true) flags.push('over_budget')
  if (state.variationsWaiting === true) flags.push('variations')
  return flags
}

/** The chips picked, as the state: Late and On time are one filter, so the newest of the two wins. */
function withFlags(state: JobsState, picked: readonly Flag[]): JobsState {
  const late = picked.includes('late')
  const onTime = picked.includes('on_time')
  const both = late && onTime
  return {
    ...state,
    late: both ? state.late !== true : late ? true : onTime ? false : null,
    // "Within budget" and "none waiting" come only from a link: a chip never clears them.
    overBudget: picked.includes('over_budget') ? true : state.overBudget === false ? false : null,
    variationsWaiting: picked.includes('variations')
      ? true
      : state.variationsWaiting === false
        ? false
        : null,
    page: 0,
  }
}

export interface JobFiltersProps {
  state: JobsState
  onChange: (next: JobsState) => void
  /** The server's stages, with their words. Until they arrive, the plan's own words. */
  stages: readonly JobStageOut[] | undefined
  managers: readonly JobPerson[] | undefined
  /** An Admin: may list deleted jobs. */
  admin: boolean
}

export function JobFilters({ state, onChange, stages, managers, admin }: JobFiltersProps) {
  const deletedId = useId()
  const stageOptions = (stages ?? STAGE_ORDER.map((key) => ({ key, label: STAGE_WORDS[key] }))).map(
    (stage) => ({ value: stage.key, label: stage.label }),
  )
  const people = managers ?? []
  const known = people.find((person) => person.id === state.manager)
  const managerValue = state.manager ?? (state.unassigned ? NOBODY : ANY)
  const managerName = state.manager
    ? (known?.name ?? MANAGER_FILTER)
    : state.unassigned
      ? UNASSIGNED
      : ANY_MANAGER
  const open: OpenChoice = state.open === null ? 'all' : state.open ? 'open' : 'done'
  const extras = hasExtras(state)
    ? extraFilterWords({
        handoverFrom: state.handoverFrom,
        handoverTo: state.handoverTo,
        company: state.company !== null,
        withinBudget: state.overBudget === false,
        noneWaiting: state.variationsWaiting === false,
      })
    : []

  return (
    <div className="flex flex-col gap-2">
      <div role="search" aria-label={FILTER_LABEL} className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={state.q}
          onSettle={(q) => {
            onChange({ ...state, q, page: 0 })
          }}
        />
        <Segmented
          size="sm"
          aria-label={OPEN_LABEL}
          value={open}
          options={(['all', 'open', 'done'] as const).map((value) => ({
            value,
            label: OPEN_WORDS[value],
          }))}
          onChange={(value) => {
            onChange({ ...state, open: value === 'all' ? null : value === 'open', page: 0 })
          }}
        />
        <ChipGroup<Flag>
          aria-label={FLAGS_LABEL}
          value={flagsOf(state)}
          options={[
            { value: 'late', label: LATE },
            { value: 'on_time', label: ON_TIME },
            { value: 'over_budget', label: OVER_BUDGET },
            { value: 'variations', label: VARIATIONS_WAITING },
          ]}
          onChange={(picked) => {
            onChange(withFlags(state, picked))
          }}
        />
        <PickList
          title={STAGE_FILTER}
          options={stageOptions}
          picked={[...state.stages]}
          onChange={(picked) => {
            onChange({
              ...state,
              stages: STAGE_ORDER.filter((stage) => picked.includes(stage)),
              page: 0,
            })
          }}
        />
        <Select
          value={managerValue}
          onValueChange={(next) => {
            onChange({
              ...state,
              manager: next === ANY || next === NOBODY ? null : next,
              unassigned: next === NOBODY,
              page: 0,
            })
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label={MANAGER_FILTER}
            className={cn('max-w-64 max-sm:w-full', TAP_HEIGHT)}
          >
            <SelectValue>{managerName}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{ANY_MANAGER}</SelectItem>
            <SelectItem value={NOBODY}>{UNASSIGNED}</SelectItem>
            {people.length > 0 ? <SelectSeparator /> : null}
            {people.map((person) => (
              <SelectItem key={person.id} value={person.id}>
                {person.name}
              </SelectItem>
            ))}
            {/* A project manager from a link who is no longer on the list still shows as picked. */}
            {state.manager && !known ? (
              <SelectItem value={state.manager}>{MANAGER_FILTER}</SelectItem>
            ) : null}
          </SelectContent>
        </Select>
        <Select
          value={state.sort}
          onValueChange={(next) => {
            const sort = SORTS.find((one) => one === next)
            if (sort) onChange({ ...state, sort, page: 0 })
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label={ORDER_LABEL}
            className={cn('max-sm:w-full', TAP_HEIGHT)}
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
        {admin ? (
          <span className="flex items-center gap-2 touch:min-h-11">
            <Switch
              id={deletedId}
              checked={state.deleted}
              onCheckedChange={(deleted) => {
                onChange({ ...state, deleted, page: 0 })
              }}
            />
            <Label htmlFor={deletedId} className="text-ui font-normal">
              {SHOW_DELETED}
            </Label>
          </span>
        ) : null}
        {isFiltered(state) ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="touch:h-11"
            onClick={() => {
              onChange(cleared(state))
            }}
          >
            {CLEAR_FILTERS}
          </Button>
        ) : null}
      </div>
      {extras.length > 0 ? (
        <p
          data-slot="extra-filters"
          className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground"
        >
          {extras.join(' ')}
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto p-0 text-caption"
            onClick={() => {
              onChange(withoutExtras(state))
            }}
          >
            {SHOW_ALL_JOBS}
          </Button>
        </p>
      ) : null}
    </div>
  )
}
