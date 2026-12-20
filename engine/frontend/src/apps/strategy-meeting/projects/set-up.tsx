/**
 * The list's two ways in, the Run tick's (PLAN-V38 T2-3, choices 8 and 9):
 *
 * - **Set up Key projects:** the first visit's suggested list (open deals of A$2M or more, the
 *   biggest first, rules only, no AI), each ticked, to accept or change, with each deal's group. A
 *   deal taken off before starts unticked and says when. One Navy button adds the ticked ones, all
 *   or none. Part 6's monthly check uses the same pop-up. A long list comes in value bands, and the
 *   buttons stay in view at the foot with how many are ticked and their value (`set-up-list.tsx`,
 *   20 Dec 2026).
 * - **Add to Key projects:** a search of the open deals not on the list (waits 250ms after typing),
 *   each with its group and Add. It stays open, so several go on in a row. Each add's message,
 *   "Northwind is on Key projects.", has Undo, and so has its row ("Added", then Undo): either
 *   takes that deal off again, once, and the row offers Add again (PLAN-V40 choice 38).
 *
 * A failed save says so in the server's plain words (PLAN-V15), in the pop-up. The list, the tiles
 * and the menu's counts read again after each add (`projectsChanged`).
 */
import { useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import {
  takeProjectOff,
  useAddProject,
  useDealsToAdd,
  useSetUpProjects,
  useSuggestedDeals,
  type StrategyDeal,
  type StrategyGroupKey,
  type StrategyProjectState,
} from '@/api/hooks/strategy-projects'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useDebounced } from '@/hooks/useDebounced'
import { changeDetail, toastProblem } from '@/lib/problems'
import { DealName, DealValue, GroupPick } from './deal-parts'
import { PopUp } from './pop-up'
import {
  ADD,
  ADD_LINE,
  ADDED,
  addedWords,
  ADDING,
  addPicked,
  CANCEL,
  dealLine,
  DEALS_FAILED,
  LOADING_DEALS,
  LOADING_SUGGESTED,
  MORE_QUALIFY,
  NO_DEALS,
  noSuggestions,
  ON_THE_LIST,
  PICK_ONE,
  pickedSummary,
  SEARCH_DEALS,
  SEARCH_DEALS_PLACEHOLDER,
  setUpDone,
  setUpLine,
  SUGGESTED_FAILED,
  UNDO,
  undoAddLabel,
} from './pop-up-words'
import { valueOf } from './set-up-bands'
import { SetUpList } from './set-up-list'
import { takenOffWords } from './panel-words'
import { ADD_TO_KEY_PROJECTS, SET_UP_KEY_PROJECTS } from './words'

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

  // One deal, or a whole band: a deal taken off before is ticked on purpose, the rest unticked.
  const tick = (some: readonly StrategyDeal[], on: boolean): void => {
    const idsOf = (offOnly: boolean): string[] =>
      some.filter((deal) => Boolean(deal.taken_off_on) === offOnly).map((d) => d.hubspot_deal_id)
    const flip = (set: ReadonlySet<string>, ids: string[], add: boolean): ReadonlySet<string> => {
      const next = new Set(set)
      for (const id of ids) {
        if (add) next.add(id)
        else next.delete(id)
      }
      return next
    }
    const takenOff = idsOf(true)
    const suggestedOnes = idsOf(false)
    if (takenOff.length > 0) setTicked((set) => flip(set, takenOff, on))
    if (suggestedOnes.length > 0) setUnticked((set) => flip(set, suggestedOnes, !on))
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
      <SetUpList
        deals={deals}
        minCents={suggested.data.min_value_cents}
        today={today}
        idPrefix={listId}
        isTicked={isTicked}
        onTick={tick}
        groupOf={(deal) => groups[deal.hubspot_deal_id] ?? deal.group}
        onGroup={(deal, group) => {
          setGroups((all) => ({ ...all, [deal.hubspot_deal_id]: group }))
        }}
      />
      {suggested.data.more ? (
        <p className="text-caption text-pretty text-muted-foreground">{MORE_QUALIFY}</p>
      ) : null}
      {problem ? (
        <p role="alert" className="text-ui text-pretty text-destructive">
          {problem}
        </p>
      ) : null}
      {/* At the foot, in view while a long list scrolls under it (`PopUp`'s `--pop-*`). */}
      <div
        data-slot="set-up-actions"
        className="sticky -bottom-(--pop-pad-b) z-10 -mx-(--pop-pad-x) -mb-(--pop-end) flex flex-col gap-3 border-t bg-popover px-(--pop-pad-x) pt-3 pb-(--pop-pad-b) sm:flex-row sm:items-center"
      >
        <p className="text-caption text-muted-foreground tabular-nums sm:mr-auto">
          {pickedSummary(picked.length, deals.length, valueOf(picked))}
        </p>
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

/**
 * One deal that may be added: its group, and Add (or what happened to it). Once added, its row and
 * its message each have Undo, which takes the deal off again, once.
 */
function DealToAdd({ deal, today }: { deal: StrategyDeal; today: string }) {
  const add = useAddProject()
  const client = useQueryClient()
  const [group, setGroup] = useState<StrategyGroupKey>(deal.group)
  const [state, setState] = useState<'open' | 'added' | 'on-list'>('open')
  // What the add made, for its Undo. Null once it is undone: the message's Undo and the row's are
  // the same one, and it acts once.
  const made = useRef<StrategyProjectState | null>(null)
  const shown = useRef<string | number | null>(null)
  // The button that was pressed goes: the focus moves on to the one that takes its place.
  const focusNext = useRef(false)
  const takeFocus = (button: HTMLButtonElement | null): void => {
    if (button && focusNext.current) {
      focusNext.current = false
      button.focus()
    }
  }
  const company = deal.company_name ?? deal.deal_name
  const nameId = useId()

  const undo = (): void => {
    const project = made.current
    if (!project) return
    made.current = null
    if (shown.current !== null) toast.dismiss(shown.current)
    setState('open')
    takeProjectOff(client, { id: project.id, version: project.version }, { keepSearch: true }).then(
      () => {
        toast(takenOffWords(company))
      },
      (error: unknown) => {
        // It is still on the list: the row says so again, with its Undo.
        made.current = project
        setState('added')
        toastProblem(error)
      },
    )
  }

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
            ref={takeFocus}
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            aria-describedby={nameId}
            aria-disabled={add.isPending || undefined}
            onClick={(event) => {
              if (add.isPending) return
              const pressed = event.currentTarget
              add.mutate(
                { hubspot_deal_id: deal.hubspot_deal_id, group, focus: false },
                {
                  onSuccess: (project) => {
                    made.current = project
                    focusNext.current = document.activeElement === pressed
                    setState('added')
                    shown.current = toast(addedWords(company), {
                      action: { label: UNDO, onClick: undo },
                    })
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
        <>
          <span role="status" className="text-caption font-semibold text-muted-foreground">
            {state === 'added' ? ADDED : ON_THE_LIST}
          </span>
          {state === 'added' ? (
            <Button
              ref={takeFocus}
              type="button"
              variant="ghost"
              size="sm"
              className="touch:h-11"
              aria-label={undoAddLabel(company)}
              onClick={(event) => {
                focusNext.current = document.activeElement === event.currentTarget
                undo()
              }}
            >
              {UNDO}
            </Button>
          ) : null}
        </>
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
