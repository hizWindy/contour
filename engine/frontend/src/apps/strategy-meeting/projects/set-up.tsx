/**
 * The list's two ways in, the Run tick's (PLAN-V38 T2-3, choices 8 and 9):
 *
 * - **Set up Key projects:** the first visit's suggested list (open deals of A$2M or more, the
 *   biggest first, rules only, no AI), each ticked, to accept or change, with each deal's group. A
 *   deal taken off before starts unticked and says when. One Navy button adds the ticked ones, all
 *   or none. Part 6's monthly check uses the same pop-up.
 * - **Add to Key projects:** a search of the open deals not on the list (waits 250ms after typing),
 *   each with its group and Add. It stays open, so several go on in a row.
 *
 * A failed save says so in the server's plain words (PLAN-V15), in the pop-up. The list, the tiles
 * and the menu's counts read again after each add (`projectsChanged`).
 */
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import {
  useAddProject,
  useDealsToAdd,
  useSetUpProjects,
  useSuggestedDeals,
  type StrategyDeal,
  type StrategyGroupKey,
} from '@/api/hooks/strategy-projects'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { Segmented } from '@/components/motion/segmented'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useDebounced } from '@/hooks/useDebounced'
import { centsOrNull } from '@/lib/money'
import { changeDetail, toastProblem } from '@/lib/problems'
import { PopUp } from './pop-up'
import {
  ADD,
  ADD_LINE,
  ADDED,
  addedWords,
  ADDING,
  addPicked,
  BD_SHORT,
  CANCEL,
  CR_SHORT,
  dealLine,
  DEALS_FAILED,
  GROUP_OF,
  LOADING_DEALS,
  LOADING_SUGGESTED,
  MORE_QUALIFY,
  NO_DEALS,
  noSuggestions,
  ON_THE_LIST,
  PICK_ONE,
  SEARCH_DEALS,
  SEARCH_DEALS_PLACEHOLDER,
  setUpDone,
  setUpLine,
  SUGGESTED_FAILED,
  SUGGESTED_LABEL,
  takenOffOn,
} from './pop-up-words'
import { ADD_TO_KEY_PROJECTS, SET_UP_KEY_PROJECTS } from './words'

const GROUP_CHOICES = [
  { value: 'bd', label: BD_SHORT },
  { value: 'cr', label: CR_SHORT },
] as const

/** The company first, then the deal, as the list names a project. */
function DealName({ deal, id }: { deal: StrategyDeal; id?: string }) {
  return (
    <span id={id} className="flex min-w-0 flex-col">
      <span className="text-ui font-semibold break-words">
        {deal.company_name ?? deal.deal_name}
      </span>
      {deal.company_name ? (
        <span className="text-caption break-words text-muted-foreground">{deal.deal_name}</span>
      ) : null}
    </span>
  )
}

function DealValue({ deal }: { deal: StrategyDeal }) {
  const value = centsOrNull(deal.amount_cents)
  return value === null ? null : (
    <Money
      value={value}
      currency="AUD"
      compact
      decimals={0}
      className="text-ui font-semibold tabular-nums"
    />
  )
}

/** A deal's group: BD or CR, for a screen reader by the deal's name. */
function GroupPick({
  deal,
  value,
  onChange,
}: {
  deal: StrategyDeal
  value: StrategyGroupKey
  onChange: (group: StrategyGroupKey) => void
}) {
  return (
    <Segmented
      aria-label={`${GROUP_OF}: ${deal.company_name ?? deal.deal_name}`}
      size="sm"
      options={GROUP_CHOICES}
      value={value}
      onChange={onChange}
      className="shrink-0"
    />
  )
}

export interface SetUpProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  today: string
  /** With no suggestion left: Add to Key projects instead. */
  onAddInstead: () => void
  /** Where the focus goes as it closes, if "Set up Key projects" has gone. */
  returnFocus?: () => HTMLElement | null
}

export function SetUpKeyProjects({
  open,
  onOpenChange,
  today,
  onAddInstead,
  returnFocus,
}: SetUpProps) {
  const suggested = useSuggestedDeals(open)
  const setUp = useSetUpProjects()
  // What the person changed; the rest is as suggested.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [groups, setGroups] = useState<Readonly<Record<string, StrategyGroupKey>>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const listId = useId()

  // Closed, it forgets the picks: the next time it opens, it starts from the suggestions again.
  const openChange = (next: boolean): void => {
    if (!next) {
      setUnticked(new Set())
      setTicked(new Set())
      setGroups({})
      setProblem(null)
    }
    onOpenChange(next)
  }

  const deals = suggested.data?.deals ?? []
  const isTicked = (deal: StrategyDeal): boolean =>
    deal.taken_off_on ? ticked.has(deal.hubspot_deal_id) : !unticked.has(deal.hubspot_deal_id)
  const picked = deals.filter(isTicked)

  const tick = (deal: StrategyDeal, on: boolean): void => {
    const id = deal.hubspot_deal_id
    const flip = (set: ReadonlySet<string>, add: boolean): ReadonlySet<string> => {
      const next = new Set(set)
      if (add) next.add(id)
      else next.delete(id)
      return next
    }
    if (deal.taken_off_on) setTicked((set) => flip(set, on))
    else setUnticked((set) => flip(set, !on))
    setProblem(null)
  }

  const submit = (): void => {
    if (setUp.isPending) return
    if (picked.length === 0) {
      setProblem(PICK_ONE)
      return
    }
    setUp.mutate(
      picked.map((deal) => ({
        hubspot_deal_id: deal.hubspot_deal_id,
        group: groups[deal.hubspot_deal_id] ?? deal.group,
        focus: false,
      })),
      {
        onSuccess: (done) => {
          toast(setUpDone(done.added, done.already, done.not_found.length))
          openChange(false)
        },
        onError: (error) => {
          const failed = toApiProblem(error)
          setProblem([failed.title, changeDetail(failed)].filter(Boolean).join('. '))
        },
      },
    )
  }

  const body = suggested.error ? (
    <ErrorState
      error={suggested.error}
      context={SUGGESTED_FAILED}
      onRetry={() => void suggested.refetch()}
    />
  ) : !suggested.data ? (
    <Pending label={LOADING_SUGGESTED}>
      <SkeletonLines count={5} />
    </Pending>
  ) : deals.length === 0 ? (
    <div className="flex flex-col items-start gap-3">
      <p className="text-ui text-pretty text-muted-foreground">
        {noSuggestions(suggested.data.min_value_cents)}
      </p>
      <Button type="button" variant="outline" className="touch:h-11" onClick={onAddInstead}>
        {ADD_TO_KEY_PROJECTS}
      </Button>
    </div>
  ) : (
    <div className="flex flex-col gap-4">
      <ul
        id={listId}
        aria-label={SUGGESTED_LABEL}
        className="flex flex-col divide-y rounded-lg border"
      >
        {deals.map((deal) => {
          const id = `${listId}-${deal.hubspot_deal_id}`
          return (
            <li
              key={deal.hubspot_deal_id}
              data-deal-id={deal.hubspot_deal_id}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5"
            >
              <Checkbox
                id={id}
                checked={isTicked(deal)}
                onCheckedChange={(on) => {
                  tick(deal, on === true)
                }}
                aria-describedby={`${id}-line`}
              />
              <label htmlFor={id} className="flex min-w-0 flex-1 flex-col gap-0.5">
                <DealName deal={deal} />
                <span id={`${id}-line`} className="text-caption text-muted-foreground">
                  {deal.taken_off_on
                    ? takenOffOn(deal.taken_off_on, today)
                    : dealLine(deal.stage, deal.owner, deal.close_on, today)}
                </span>
              </label>
              <DealValue deal={deal} />
              <GroupPick
                deal={deal}
                value={groups[deal.hubspot_deal_id] ?? deal.group}
                onChange={(group) => {
                  setGroups((all) => ({ ...all, [deal.hubspot_deal_id]: group }))
                }}
              />
            </li>
          )
        })}
      </ul>
      {suggested.data.more ? (
        <p className="text-caption text-pretty text-muted-foreground">{MORE_QUALIFY}</p>
      ) : null}
      {problem ? (
        <p role="alert" className="text-ui text-pretty text-destructive">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          className="touch:h-11"
          onClick={() => {
            openChange(false)
          }}
        >
          {CANCEL}
        </Button>
        <Button
          type="button"
          className="touch:h-11"
          aria-disabled={setUp.isPending || undefined}
          onClick={submit}
        >
          {setUp.isPending ? ADDING : addPicked(picked.length)}
        </Button>
      </div>
    </div>
  )

  return (
    <PopUp
      open={open}
      onOpenChange={openChange}
      title={SET_UP_KEY_PROJECTS}
      description={suggested.data ? setUpLine(suggested.data.min_value_cents) : undefined}
      slot="set-up-key-projects"
      wide
      returnFocus={returnFocus}
    >
      {body}
    </PopUp>
  )
}

/** One deal that may be added: its group, and Add (or what happened to it). */
function DealToAdd({ deal, today }: { deal: StrategyDeal; today: string }) {
  const add = useAddProject()
  const [group, setGroup] = useState<StrategyGroupKey>(deal.group)
  const [state, setState] = useState<'open' | 'added' | 'on-list'>('open')
  const company = deal.company_name ?? deal.deal_name
  const nameId = useId()
  return (
    <li
      data-deal-id={deal.hubspot_deal_id}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <DealName deal={deal} id={nameId} />
        <span className="text-caption text-muted-foreground">
          {dealLine(deal.stage, deal.owner, deal.close_on, today)}
        </span>
      </span>
      <DealValue deal={deal} />
      {state === 'open' ? (
        <>
          <GroupPick deal={deal} value={group} onChange={setGroup} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            aria-describedby={nameId}
            aria-disabled={add.isPending || undefined}
            onClick={() => {
              if (add.isPending) return
              add.mutate(
                { hubspot_deal_id: deal.hubspot_deal_id, group, focus: false },
                {
                  onSuccess: () => {
                    setState('added')
                    toast(addedWords(company))
                  },
                  onError: (error) => {
                    if (toApiProblem(error).code === 'already_on_list') {
                      setState('on-list')
                      return
                    }
                    toastProblem(error)
                  },
                },
              )
            }}
          >
            {add.isPending ? ADDING : ADD}
          </Button>
        </>
      ) : (
        <span role="status" className="text-caption font-semibold text-muted-foreground">
          {state === 'added' ? ADDED : ON_THE_LIST}
        </span>
      )}
    </li>
  )
}

export interface AddProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  today: string
  /**
   * Where the focus goes as it closes, if the button that opened it has gone: opened from Set up
   * ("Add instead"), that button closed with Set up.
   */
  returnFocus?: () => HTMLElement | null
}

export function AddToKeyProjects({ open, onOpenChange, today, returnFocus }: AddProps) {
  const [typed, setTyped] = useState('')
  const words = useDebounced(typed.trim(), 250)
  const deals = useDealsToAdd(words, open)
  const search = useRef<HTMLInputElement>(null)
  const list = deals.data?.deals ?? []
  return (
    <PopUp
      open={open}
      onOpenChange={(next) => {
        if (!next) setTyped('')
        onOpenChange(next)
      }}
      title={ADD_TO_KEY_PROJECTS}
      description={ADD_LINE}
      initialFocus={search}
      slot="add-to-key-projects"
      wide
      returnFocus={returnFocus}
    >
      <div className="flex flex-col gap-4">
        <Input
          ref={search}
          type="search"
          aria-label={SEARCH_DEALS}
          placeholder={SEARCH_DEALS_PLACEHOLDER}
          autoComplete="off"
          maxLength={120}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value)
          }}
          className="touch:h-11 touch:text-body max-sm:text-body"
        />
        {deals.error && !deals.data ? (
          <ErrorState
            error={deals.error}
            context={DEALS_FAILED}
            onRetry={() => void deals.refetch()}
          />
        ) : !deals.data ? (
          <Pending label={LOADING_DEALS}>
            <SkeletonLines count={5} />
          </Pending>
        ) : list.length === 0 ? (
          <p role="status" className="text-ui text-pretty text-muted-foreground">
            {NO_DEALS}
          </p>
        ) : (
          <ul
            aria-label={SEARCH_DEALS}
            aria-busy={deals.isFetching || undefined}
            className="flex flex-col divide-y rounded-lg border"
          >
            {list.map((deal) => (
              <DealToAdd key={deal.hubspot_deal_id} deal={deal} today={today} />
            ))}
          </ul>
        )}
      </div>
    </PopUp>
  )
}
