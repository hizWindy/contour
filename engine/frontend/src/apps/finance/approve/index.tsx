/**
 * Claims to approve (PLAN-V35 T2-3, choices 15 to 17): everyone's claims, for a person with the
 * "Approve claims" tick. Contour pays no one: this page keeps the record.
 *
 * - **The filters are the address** (`../address.ts`), by the server's own names, so Today's and
 *   Reporting's links open the list their number counted, and Back steps through each change.
 *   No step picked is every step. A month or "paid in the last 30 days" from a link shows as a
 *   note that can be taken off.
 * - **The totals** are the server's, for everything that matches, not only this page.
 * - **Pick many, then one button:** "Approve 4 claims" (the Navy one), "Mark 4 claims paid" (it
 *   asks the pay date) and "Undo approve for 4 claims". Each counts only the picked claims it can
 *   change. A tick box shows only on a claim a batch can change: never on my own claim, and never
 *   for a Viewer.
 * - **What a batch left as it was** stays on the page, claim by claim, with why in plain words
 *   (your own claim, already paid, changed by someone else), until it is hidden.
 * - **What is on screen is what is decided:** each decision names its claim with the change mark
 *   of the row, or of the panel, the approver is looking at. A claim its person changed since is
 *   left as it was and read again.
 * - **The focus stays in the work:** after a change it goes back to the button that made it,
 *   else to the claim's panel, else to the claim's row, the next row or the list
 *   (`focus-back.ts`). A button that waits for a change is marked as off, not `disabled`, so it
 *   keeps the focus meanwhile.
 * - **Flags are words:** "No receipt", "Over the limit" and "Waiting 8 days", each with an icon.
 * - **Download for the pay run:** every approved claim not paid yet, as a CSV file.
 * - **View only:** a Viewer with the tick reads the list and downloads the file, and has no
 *   buttons. The page says so once, at the top.
 * - **States:** a still skeleton of rows, "No claims match." with a way back to all of them, a
 *   failure in plain words with Try again, and "Not open to you" without the tick.
 */
import { ClipboardCheck, Download, Eye, X } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import {
  CLAIMS_PAGE,
  fetchPayRun,
  seenOf,
  useApproverClaims,
  useClaimForm,
  type ApproverClaims,
  type Claim,
  type ClaimSeen,
} from '@/api/hooks/finance'
import { FeatureGuard } from '@/auth/guard'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { ChipGroup, Segmented } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { Pager } from '@/components/pager'
import { Pending } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { saveFile } from '@/lib/download'
import { formatMonthYear } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import {
  AGE_FILTERS,
  approveQuery,
  CLAIM_STATUSES,
  FLAG_FILTERS,
  isFiltered,
  NO_FILTERS,
  readApprove,
  writeApprove,
  type AgeFilter,
  type ApproveAddress,
  type FlagFilter,
  type ListOrder,
} from '../address'
import { ClaimPanel } from '../claims/claim-panel'
import { ClaimRow, ClaimRowSkeleton } from '../claims/row'
import {
  A_CLAIM,
  AGE_LABEL,
  AGE_WORDS,
  ANY_AGE,
  ANY_CATEGORY,
  APPROVE_PURPOSE,
  approveWords,
  CATEGORY_LABEL,
  CLAIMS_FAILED,
  CLAIMS_TO_APPROVE,
  EVERY_STEP,
  EVERYONE,
  FILTERS,
  FLAG_FILTER_WORDS,
  FLAG_LABEL,
  LOADING_CLAIMS,
  markPaidWords,
  matchWords,
  monthWords,
  NO_FLAG_FILTER,
  NO_MATCH,
  NO_MATCH_NEXT,
  NONE_AT_ALL,
  NONE_AT_ALL_NEXT,
  ORDER_LABEL,
  ORDER_WORDS,
  paidDaysWords,
  PAY_RUN,
  PAY_RUN_BUSY,
  PAY_RUN_NOTE,
  PERSON_FILTER,
  PICK_ALL,
  pickedWords,
  pickOne,
  REMOVE_FILTER,
  SHOW_ALL,
  SKIPPED_CLOSE,
  skippedTitle,
  skipWords,
  STATUS_WORDS,
  STEP_LABEL,
  undoApproveWords,
  UNKNOWN_PERSON,
  VIEW_ONLY,
  YOURS,
} from '../words'
import { PayDialog, SendBackDialog } from './dialogs'
import { useFocusBack } from './focus-back'
import { useDecide, type SkippedClaim } from './use-decide'

/** A select's value for "no filter": a select can't hold an empty one. */
const ALL = 'all'

const STEP_OPTIONS = CLAIM_STATUSES.map((status) => ({
  value: status,
  label: STATUS_WORDS[status],
}))

const ORDER_OPTIONS: readonly { value: ListOrder; label: string }[] = [
  { value: 'oldest', label: ORDER_WORDS.oldest },
  { value: 'newest', label: ORDER_WORDS.newest },
]

/** The row's link, to give the focus back to as its claim's panel closes. */
function rowLink(id: string | null): HTMLElement | null {
  if (id === null) return null
  return document.querySelector<HTMLElement>(`[data-claim-row="${CSS.escape(id)}"] a`)
}

/**
 * A button while a change is on its way: dimmed and marked as off, but still able to hold the
 * keyboard's focus (a `disabled` button drops it to the top of the page). Its press does nothing
 * meanwhile.
 */
const WAITS = 'aria-disabled:opacity-50'

function idsOf(claims: readonly { id: string }[]): string[] {
  return claims.map((claim) => claim.id)
}

/** The picked claims a batch button can change, as the list shows them. */
function withAction(claims: readonly Claim[], action: Claim['actions'][number]): Claim[] {
  return claims.filter((claim) => claim.actions.includes(action))
}

function canBatch(claim: Claim): boolean {
  return (
    claim.actions.includes('approve') ||
    claim.actions.includes('mark_paid') ||
    claim.actions.includes('undo_approve')
  )
}

export default function ApproveClaimsPage() {
  return (
    <FeatureGuard feature="finance.approve" page={CLAIMS_TO_APPROVE}>
      <ApproveClaims />
    </FeatureGuard>
  )
}

function ApproveClaims() {
  const [params, setParams] = useSearchParams()
  const address = readApprove(params)
  const list = useApproverClaims(approveQuery(address))
  const page = list.data
  const items = page?.items ?? []

  const decide = useDecide((id) => {
    const claim = items.find((one) => one.id === id)
    return claim ? `${claim.person.name}, ${claim.what_for}` : null
  })
  // After a change the focus goes back to its button, else to the claim's panel or the list
  // (`focus-back.ts`): never to the top of the page.
  const listPart = useRef<HTMLElement>(null)
  const focus = useFocusBack(listPart)

  // The picked claims, for the list that is on screen: another filter or page starts with none.
  const listKey = writeApprove(params, { claim: null }).toString()
  const [picked, setPicked] = useState<{ of: string; ids: ReadonlySet<string> }>({
    of: listKey,
    ids: new Set(),
  })
  const pickedIds = picked.of === listKey ? picked.ids : new Set<string>()
  const setIds = (ids: ReadonlySet<string>): void => {
    setPicked({ of: listKey, ids })
  }
  const clearPicked = (): void => {
    setIds(new Set())
  }

  // The claims to mark paid, as they were on screen when the question opened.
  const [paying, setPaying] = useState<readonly Claim[] | null>(null)
  const [sendingBack, setSendingBack] = useState<Claim | null>(null)
  // The claim opened last: its row gets the focus back as the panel closes.
  const [lastClaim, setLastClaim] = useState(address.claim)
  if (address.claim !== null && address.claim !== lastClaim) setLastClaim(address.claim)

  const change = (next: Partial<ApproveAddress>, replace = false): void => {
    setParams((current) => writeApprove(current, next), { replace, preventScrollReset: true })
  }
  /** A filter changed: the list starts from its first page again. */
  const filter = (next: Partial<ApproveAddress>): void => {
    change({ ...next, page: 1 })
  }

  const canDecide = page?.can_decide === true
  const pickable = canDecide ? items.filter(canBatch) : []
  const chosen = pickable.filter((claim) => pickedIds.has(claim.id))
  const toApprove = withAction(chosen, 'approve')
  const toPay = withAction(chosen, 'mark_paid')
  const toUndo = withAction(chosen, 'undo_approve')
  const known = items.find((claim) => claim.id === address.claim)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={CLAIMS_TO_APPROVE}
        description={APPROVE_PURPOSE}
        icon={ClipboardCheck}
        actions={<PayRunButton />}
      />

      {page && !page.can_decide ? (
        <p
          data-slot="view-only"
          className="flex items-start gap-2 rounded-lg border bg-secondary p-3 text-ui"
        >
          <Eye aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {VIEW_ONLY}
        </p>
      ) : null}

      <Filters address={address} page={page} onFilter={filter} />

      {decide.skipped.length > 0 ? (
        <SkippedBox skipped={decide.skipped} onHide={decide.clearSkipped} />
      ) : null}

      <section
        ref={listPart}
        tabIndex={-1}
        aria-label={CLAIMS_TO_APPROVE}
        className="flex flex-col gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {list.isPending ? (
          <Pending label={LOADING_CLAIMS}>
            <div className="flex flex-col gap-3">
              <div className="h-9 touch:h-11" />
              <ul className="divide-y rounded-lg border bg-card">
                {Array.from({ length: 5 }, (_, index) => (
                  <ClaimRowSkeleton key={index} />
                ))}
              </ul>
            </div>
          </Pending>
        ) : list.isError ? (
          <ErrorState
            error={list.error}
            context={CLAIMS_FAILED}
            onRetry={() => {
              void list.refetch()
            }}
          />
        ) : page && items.length > 0 ? (
          <>
            <ListBar
              page={page}
              pickable={pickable.length}
              picked={chosen.length}
              onPickAll={(all) => {
                setIds(all ? new Set(pickable.map((claim) => claim.id)) : new Set())
              }}
            >
              {toApprove.length > 0 ? (
                <Button
                  type="button"
                  aria-disabled={decide.busy || undefined}
                  className={WAITS}
                  onClick={() => {
                    if (decide.busy) return
                    focus.remember(idsOf(toApprove))
                    decide.approve(toApprove.map(seenOf), () => {
                      clearPicked()
                      focus.back()
                    })
                  }}
                >
                  {approveWords(toApprove.length)}
                </Button>
              ) : null}
              {toPay.length > 0 ? (
                <Button
                  type="button"
                  variant={toApprove.length > 0 ? 'outline' : 'default'}
                  aria-disabled={decide.busy || undefined}
                  className={WAITS}
                  onClick={() => {
                    if (decide.busy) return
                    focus.remember(idsOf(toPay))
                    setPaying(toPay)
                  }}
                >
                  {markPaidWords(toPay.length)}
                </Button>
              ) : null}
              {toUndo.length > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  aria-disabled={decide.busy || undefined}
                  className={WAITS}
                  onClick={() => {
                    if (decide.busy) return
                    focus.remember(idsOf(toUndo))
                    decide.undo(toUndo.map(seenOf), () => {
                      clearPicked()
                      focus.back()
                    })
                  }}
                >
                  {undoApproveWords(toUndo.length)}
                </Button>
              ) : null}
            </ListBar>
            <ul
              data-slot="claims"
              aria-busy={list.isPlaceholderData || undefined}
              className={cn(
                'divide-y overflow-hidden rounded-lg border bg-card transition-opacity duration-150',
                list.isPlaceholderData && 'opacity-60',
              )}
            >
              {items.map((claim) => (
                <ClaimRow
                  key={claim.id}
                  claim={claim}
                  search={`?${writeApprove(params, { claim: claim.id }).toString()}`}
                  open={claim.id === address.claim}
                  showPerson
                  mark={claim.mine ? <Badge variant="outline">{YOURS}</Badge> : undefined}
                  tick={
                    canDecide && canBatch(claim) ? (
                      <Checkbox
                        checked={pickedIds.has(claim.id)}
                        aria-label={pickOne(claim.person.name, claim.what_for)}
                        className="mt-0.5"
                        onCheckedChange={(checked) => {
                          const next = new Set(pickedIds)
                          if (checked === true) next.add(claim.id)
                          else next.delete(claim.id)
                          setIds(next)
                        }}
                      />
                    ) : canDecide && pickable.length > 0 ? (
                      // Keeps the names in one line under each other.
                      <span aria-hidden="true" className="block size-4" />
                    ) : undefined
                  }
                />
              ))}
            </ul>
            {page.total > CLAIMS_PAGE ? (
              <Pager
                page={{ pageIndex: address.page - 1, pageSize: CLAIMS_PAGE, total: page.total }}
                onPageChange={(index) => {
                  change({ page: index + 1 })
                }}
              />
            ) : null}
          </>
        ) : isFiltered(address) || address.page > 1 ? (
          <EmptyState
            title={NO_MATCH}
            description={NO_MATCH_NEXT}
            action={
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  change(NO_FILTERS)
                }}
              >
                {SHOW_ALL}
              </Button>
            }
          />
        ) : (
          <EmptyState icon={ClipboardCheck} title={NONE_AT_ALL} description={NONE_AT_ALL_NEXT} />
        )}
      </section>

      <ClaimPanel
        claimId={address.claim}
        known={known}
        view="approver"
        {...(canDecide
          ? {
              decide: {
                busy: decide.busy,
                approve: (claims: readonly ClaimSeen[]) => {
                  if (decide.busy) return
                  focus.remember(idsOf(claims))
                  decide.approve(claims, focus.back)
                },
                undo: (claims: readonly ClaimSeen[]) => {
                  if (decide.busy) return
                  focus.remember(idsOf(claims))
                  decide.undo(claims, focus.back)
                },
                askSendBack: (claim: Claim) => {
                  if (decide.busy) return
                  focus.remember([claim.id])
                  setSendingBack(claim)
                },
                askPay: (claim: Claim) => {
                  if (decide.busy) return
                  focus.remember([claim.id])
                  setPaying([claim])
                },
              },
            }
          : {})}
        onClose={() => {
          change({ claim: null }, true)
        }}
        // The row left the list (its claim moved a step): the list itself.
        returnFocus={() => rowLink(lastClaim) ?? listPart.current}
      />

      <PayDialog
        claims={paying}
        busy={decide.busy}
        onPay={(paidOn) => {
          if (!paying) return
          decide.pay(paying.map(seenOf), paidOn, () => {
            setPaying(null)
            clearPicked()
          })
        }}
        onClose={() => {
          setPaying(null)
        }}
        onClosed={() => {
          focus.back(true)
        }}
      />
      <SendBackDialog
        claim={sendingBack}
        busy={decide.busy}
        problem={decide.sendBackProblem}
        onSend={(claim, note) => {
          decide.sendBack(claim, note, () => {
            setSendingBack(null)
          })
        }}
        onClose={() => {
          decide.clearSendBack()
          setSendingBack(null)
        }}
        onClosed={() => {
          focus.back(true)
        }}
      />
    </div>
  )
}

/** "Download for the pay run": the file, saved by the browser. */
function PayRunButton() {
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const noteId = useId()
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button
        type="button"
        variant="outline"
        // Not `disabled`: that would drop the keyboard's focus to the top of the page while the
        // file is made. A second press is stopped below.
        aria-disabled={busy || undefined}
        className={WAITS}
        aria-busy={busy}
        aria-describedby={noteId}
        onClick={() => {
          if (running.current) return
          running.current = true
          setBusy(true)
          fetchPayRun()
            .then((file) => {
              saveFile(file.blob, file.filename)
            })
            .catch(toastProblem)
            .finally(() => {
              running.current = false
              setBusy(false)
            })
        }}
      >
        <Download aria-hidden="true" />
        {busy ? PAY_RUN_BUSY : PAY_RUN}
      </Button>
      <p id={noteId} className="text-caption text-muted-foreground">
        {PAY_RUN_NOTE}
      </p>
    </div>
  )
}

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
        <SelectTrigger id={id} className="w-full">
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

/** A filter that only a link sets (a month, "paid in the last 30 days"): its words, and a way off. */
function FilterNote({ words, onRemove }: { words: string; onRemove: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-slot="filter-note"
      aria-label={`${REMOVE_FILTER}: ${words}`}
      onClick={onRemove}
    >
      {words}
      <X aria-hidden="true" />
    </Button>
  )
}

function Filters({
  address,
  page,
  onFilter,
}: {
  address: ApproveAddress
  page: ApproverClaims | undefined
  onFilter: (next: Partial<ApproveAddress>) => void
}) {
  const stepsId = useId()
  const orderId = useId()
  const categories = useClaimForm().data?.categories ?? []

  const people = (page?.people ?? []).map((person) => ({ value: person.id, label: person.name }))
  if (address.person !== null && !people.some((person) => person.value === address.person)) {
    people.push({ value: address.person, label: UNKNOWN_PERSON })
  }
  const kinds = categories.map((category) => ({ value: category.key, label: category.name }))
  if (address.category !== null && !kinds.some((kind) => kind.value === address.category)) {
    // A category switched off since: its name from a claim on the page, else its key.
    const named = page?.items.find((claim) => claim.category.key === address.category)
    kinds.push({ value: address.category, label: named?.category.name ?? address.category })
  }

  // A filter only a link sets (a month, "paid in the last 30 days"): its row shows only then.
  const linked = Boolean(address.month) || Boolean(address.paidMonth) || address.paidDays !== null

  return (
    <section aria-label={FILTERS} data-slot="claim-filters" className="flex flex-col gap-4">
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
        <div className="flex flex-col gap-1.5">
          <span id={orderId} className="text-caption font-semibold text-muted-foreground">
            {ORDER_LABEL}
          </span>
          <Segmented<ListOrder>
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <FilterSelect
          label={FLAG_LABEL}
          value={address.flag}
          none={NO_FLAG_FILTER}
          options={FLAG_FILTERS.map((flag) => ({ value: flag, label: FLAG_FILTER_WORDS[flag] }))}
          onChange={(flag) => {
            onFilter({ flag: flag as FlagFilter | null })
          }}
        />
        <FilterSelect
          label={PERSON_FILTER}
          value={address.person}
          none={EVERYONE}
          options={people}
          disabled={!page && address.person === null}
          onChange={(person) => {
            onFilter({ person })
          }}
        />
        <FilterSelect
          label={CATEGORY_LABEL}
          value={address.category}
          none={ANY_CATEGORY}
          options={kinds}
          onChange={(category) => {
            onFilter({ category })
          }}
        />
        <FilterSelect
          label={AGE_LABEL}
          value={address.age}
          none={ANY_AGE}
          options={AGE_FILTERS.map((age) => ({ value: age, label: AGE_WORDS[age] }))}
          onChange={(age) => {
            onFilter({ age: age as AgeFilter | null })
          }}
        />
      </div>
      {linked ? (
        <div className="flex flex-wrap items-center gap-2">
          {address.month ? (
            <FilterNote
              words={monthWords('spent', formatMonthYear(`${address.month}-01`))}
              onRemove={() => {
                onFilter({ month: null })
              }}
            />
          ) : null}
          {address.paidMonth ? (
            <FilterNote
              words={monthWords('paid', formatMonthYear(`${address.paidMonth}-01`))}
              onRemove={() => {
                onFilter({ paidMonth: null })
              }}
            />
          ) : null}
          {address.paidDays !== null ? (
            <FilterNote
              words={paidDaysWords(address.paidDays)}
              onRemove={() => {
                onFilter({ paidDays: null })
              }}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

/** Over the list: its totals, "pick all" and the batch buttons. */
function ListBar({
  page,
  pickable,
  picked,
  onPickAll,
  children,
}: {
  page: ApproverClaims
  pickable: number
  picked: number
  onPickAll: (all: boolean) => void
  children: ReactNode
}) {
  const all = pickable > 0 && picked === pickable
  return (
    <div
      data-slot="claims-bar"
      className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2 touch:min-h-11"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pl-4">
        {pickable > 0 ? (
          <Checkbox
            checked={all ? true : picked > 0 ? 'indeterminate' : false}
            aria-label={PICK_ALL}
            onCheckedChange={(checked) => {
              onPickAll(checked === true)
            }}
          />
        ) : null}
        <p data-slot="claims-totals" className="text-ui text-muted-foreground" aria-live="polite">
          {picked > 0 ? `${pickedWords(picked)} · ` : ''}
          {matchWords(page.total)}
          {' · '}
          <Money
            value={page.amount_total}
            currency="AUD"
            className="font-semibold text-foreground"
          />
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

/** The claims the last batch left as they were, each with why. */
function SkippedBox({ skipped, onHide }: { skipped: readonly SkippedClaim[]; onHide: () => void }) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      data-slot="claims-skipped"
      className="flex flex-col gap-2 rounded-lg border border-review bg-review-soft p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={titleId} role="status" className="text-ui font-semibold text-review-ink">
          {skippedTitle(skipped.length)}
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={onHide}>
          {SKIPPED_CLOSE}
        </Button>
      </div>
      <ul className="flex flex-col gap-1">
        {skipped.map((one) => (
          <li key={one.id} className="text-ui text-foreground">
            <span className="font-semibold">{one.label ?? A_CLAIM}:</span> {skipWords(one)}
          </li>
        ))}
      </ul>
    </section>
  )
}
