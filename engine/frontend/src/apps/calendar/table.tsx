/**
 * The Table look (PLAN-V41 T2-3, choices 12, 14 and 15): the client meetings of the days on the
 * screen, one row each, to scan and to sort. It loads the first time it is opened, ahead of the
 * press where it can (`warm-looks.ts`).
 *
 * - **Client meetings only,** from our own copy, so it works before Outlook is connected.
 * - **On a laptop it is the app's own table** (`DataTable`), used as it is. That one leaves sorting
 *   to the server; here every row is on the page already, so `table-rows.ts` sorts them. On a phone
 *   each meeting is a card (`table-cards.tsx`), and a list picks the order.
 * - **The soonest first** at the start. When, Company, Pre-read and Follow-up sort.
 * - **One filter at a time:** Needs a pre-read, Needs follow-up, or Cancelled. Cancelled meetings
 *   show only with theirs. While today is on the screen, Needs follow-up has the last 7 days' too,
 *   as Board's list.
 * - **Opening one** is a click anywhere on its row, or Enter. J and K move, and take the focus to
 *   the company's link, so a screen reader hears each one and the focus comes back to it after.
 * - **The address holds the filter and the order,** so a reload and a shared link keep them.
 * - **Other days** dim the rows until theirs come. Other people show the shape of the rows, never
 *   somebody else's meetings.
 */
import { createColumnHelper, type OnChangeFn, type SortingState } from '@tanstack/react-table'
import {
  createContext,
  use,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react'
import { Link, useNavigate } from 'react-router'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import type { MeetingWho } from '@/api/types'
import { DataTable } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ChipGroup } from '@/components/motion'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { ClientLines } from './client-lines'
import { emptyList, type ClientListProps } from './client-list'
import { listWhen } from './event-words'
import { joinMeeting } from './join'
import { JoinLink } from './join-link'
import { useFocusAfter } from './focus-after'
import { KeysHint } from './keys-hint'
import { useMeetingActions } from './meeting-actions'
import { FollowUpMark, PreReadMark } from './status-marks'
import { TableCards } from './table-cards'
import {
  SORT_KEYS,
  SOONEST_FIRST,
  sortRows,
  TABLE_FILTERS,
  tableRows,
  tableViewFrom,
  withTableView,
  type TableFilter,
  type TableSort,
} from './table-rows'
import { useAddress } from './use-address'
import { periodWords, type Period } from './view'
import {
  CLEAR_FILTER,
  COMPANY,
  FILTER_LABEL,
  FILTER_WORDS,
  filteredEmpty,
  FOLLOW_UP,
  meetingCount,
  meetingName,
  meetingsLabel,
  MOVE_MEETINGS_HINT,
  NOT_KNOWN,
  peopleWords,
  PRE_READ,
  SORT_CHOICES,
  SORT_LABEL,
  WHEN,
  WHERE,
  whereWords,
  WHO,
  WHOSE,
  whoseWords,
} from './view-words'

const FILTER_OPTIONS = TABLE_FILTERS.map((value) => ({ value, label: FILTER_WORDS[value] }))

const help = createColumnHelper<MeetingRangeItem>()

/** A cell of plain words, cut short when they don't fit: the whole of them is its tooltip. */
function Words({ children }: { children: string | null }) {
  return children === null ? (
    <span className="text-muted-foreground">{NOT_KNOWN}</span>
  ) : (
    <span title={children} className="block truncate">
      {children}
    </span>
  )
}

/** What a row says and opens, the same in the table and on the phone's cards. */
interface RowWords {
  whenOf: (item: MeetingRangeItem) => string
  hrefOf: (item: MeetingRangeItem) => string
}

/**
 * The columns are the same ones for as long as the table is there, and read the days and the address
 * from here. A cell made again is drawn again, and would drop the focus it had.
 */
const RowContext = createContext<RowWords>({ whenOf: () => NOT_KNOWN, hrefOf: () => '' })

function When({ item }: { item: MeetingRangeItem }) {
  return use(RowContext).whenOf(item)
}

/** The company, which opens the meeting. */
function Company({ item }: { item: MeetingRangeItem }) {
  const name = meetingName(item)
  return (
    <Link
      to={use(RowContext).hrefOf(item)}
      preventScrollReset
      title={name}
      // On touch it is as tall as its row, which is no taller for it.
      className="block truncate rounded-sm font-semibold underline-offset-4 hover:underline touch:-my-3 touch:py-3"
      // The row opens the same panel: one click is one opening.
      onClick={(event) => {
        event.stopPropagation()
      }}
    >
      {name}
    </Link>
  )
}

/** Where it is, with "Join" beside it for my own online meeting (T2-8). */
function Where({ item }: { item: MeetingRangeItem }) {
  const { whenOf } = use(RowContext)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Words>{whereWords(item)}</Words>
      <JoinLink
        href={joinMeeting(item)}
        context={`${meetingName(item)}, ${whenOf(item)}`}
        look="word"
      />
    </span>
  )
}

/**
 * How the columns share the table: When, Pre-read and Follow-up are always whole, and the words that
 * can be long share what is left and are cut short there. Under `max-w` they get no narrower, and
 * the table scrolls sideways instead. Who and Where go first, by the table's own width: the side
 * menu takes some of the screen's.
 */
const SHARE = {
  company: 'w-[40%] max-w-30',
  other: 'w-[30%] max-w-24 @max-[54rem]:hidden',
  whose: 'w-[24%] max-w-24',
}

const whoseColumn = help.accessor(whoseWords, {
  id: 'whose',
  header: WHOSE,
  enableSorting: false,
  meta: { className: SHARE.whose },
  cell: (info) => <Words>{info.getValue()}</Words>,
})

const COLUMNS = [
  help.accessor('starts_at', {
    id: 'when',
    header: WHEN,
    sortDescFirst: false,
    meta: { className: 'whitespace-nowrap tabular-nums' },
    cell: (info) => <When item={info.row.original} />,
  }),
  help.accessor(meetingName, {
    id: 'company',
    header: COMPANY,
    sortDescFirst: false,
    meta: { className: SHARE.company },
    cell: (info) => <Company item={info.row.original} />,
  }),
  help.accessor(peopleWords, {
    id: 'who',
    header: WHO,
    enableSorting: false,
    meta: { className: SHARE.other },
    cell: (info) => <Words>{info.getValue()}</Words>,
  }),
  help.accessor(whereWords, {
    id: 'where',
    header: WHERE,
    enableSorting: false,
    meta: { className: SHARE.other },
    cell: (info) => <Where item={info.row.original} />,
  }),
  help.accessor('pre_read', {
    id: 'pre_read',
    header: PRE_READ,
    sortDescFirst: false,
    cell: (info) => <PreReadMark item={info.row.original} />,
  }),
  help.accessor('follow_up', {
    id: 'follow_up',
    header: FOLLOW_UP,
    sortDescFirst: false,
    cell: (info) => <FollowUpMark item={info.row.original} />,
  }),
]

/** On My team and All, whose each is comes before how far it is. */
const COLUMNS_WITH_WHOSE = [...COLUMNS.slice(0, 4), whoseColumn, ...COLUMNS.slice(4)]

/** The order, for a screen with no headers to press. */
function SortSelect({ sort, onChange }: { sort: TableSort; onChange: (sort: TableSort) => void }) {
  const now = SORT_CHOICES.find((one) => one.sort.key === sort.key && one.sort.desc === sort.desc)
  // An address can ask for an order this list doesn't have, like Company from Z to A.
  const shown = now ?? SORT_CHOICES.find((one) => one.sort.key === sort.key)
  return (
    <Select
      value={shown?.value}
      onValueChange={(next) => {
        const picked = SORT_CHOICES.find((one) => one.value === next)
        if (picked) onChange(picked.sort)
      }}
    >
      <SelectTrigger aria-label={SORT_LABEL} className="min-w-40 flex-1">
        <SelectValue>{`${SORT_LABEL}: ${shown?.label ?? ''}`}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {SORT_CHOICES.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** The rows on the screen, with the days and the people they are of. */
interface Shown {
  who: MeetingWho
  period: Period
  rows: readonly MeetingRangeItem[]
}

export default function TableLook({
  period,
  zone,
  who,
  range,
  failed,
  whose,
  book,
  lastFocus,
}: ClientListProps) {
  const actions = useMeetingActions()
  const navigate = useNavigate()
  const onPhone = useMediaQuery(PHONE)
  const [params, changeAddress] = useAddress()
  const { filter, sort } = tableViewFrom(params)
  const change = (next: { filter?: TableFilter | null; sort?: TableSort }): void => {
    changeAddress((current) => withTableView(current, { ...tableViewFrom(current), ...next }), {
      replace: true,
      preventScrollReset: true,
    })
  }

  const now = useMemo<Shown | null>(
    () =>
      range === undefined
        ? null
        : {
            who,
            period,
            rows: sortRows(tableRows(range, period, zone, filter), {
              key: sort.key,
              desc: sort.desc,
            }),
          },
    // The period is made again on each draw: its first day, how long it is, and whether today is in
    // it say which one it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range, who, period.span, period.first, period.hasToday, zone, filter, sort.key, sort.desc],
  )
  // The last rows of the same people stay, dimmed, while other days are on their way.
  const [kept, setKept] = useState<Shown | null>(now)
  if (now !== null && now !== kept) setKept(now)
  const loading = now === null
  const shown = now ?? (kept?.who === who ? kept : { who, period, rows: [] })

  const hrefOf = actions?.hrefOf
  const words = useMemo<RowWords>(
    () => ({
      whenOf: (item) => listWhen(item.starts_at, shown.period, zone),
      hrefOf: (item) => hrefOf?.(item) ?? '',
    }),
    [shown.period, zone, hrefOf],
  )

  // --- The keys ------------------------------------------------------------------------------------
  const table = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string | null>(null)
  /** Marks a row and takes the focus to its link, where a panel gives it back. */
  const moveTo = (key: string): void => {
    setActive(key)
    table.current
      ?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(key)}"] a`)
      ?.focus({ preventScroll: true })
  }
  const onFocus = (event: FocusEvent<HTMLElement>): void => {
    const row = event.target.closest<HTMLElement>('[data-row-id]')
    if (row?.dataset.rowId) setActive(row.dataset.rowId)
  }
  const open = (key: string): void => {
    const item = shown.rows.find((row) => row.key === key)
    if (item) void navigate(words.hrefOf(item), { preventScrollReset: true })
  }

  // A row that leaves (its filter no longer fits, or other days came) hands its focus on.
  const view = useRef<HTMLDivElement>(null)
  useFocusAfter({
    lastRef: lastFocus,
    box: view,
    heading: () => document.getElementById('calendar-days'),
  })

  const sorting: SortingState = [{ id: sort.key, desc: sort.desc }]
  const onSortingChange: OnChangeFn<SortingState> = (update) => {
    const [first] = typeof update === 'function' ? update(sorting) : update
    const key = SORT_KEYS.find((value) => value === first?.id) ?? SOONEST_FIRST.key
    change({ sort: { key, desc: first?.desc ?? false } })
  }

  // --- Nothing to show -----------------------------------------------------------------------------
  const none = now !== null && now.rows.length === 0
  const said = none && filter === null
  let empty: ReactNode = null
  if (none && filter !== null) {
    empty = (
      <EmptyState
        title={filteredEmpty(filter, period)}
        headingLevel={3}
        className="border-0 p-3"
        action={
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              change({ filter: null })
            }}
          >
            {CLEAR_FILTER}
          </Button>
        }
      />
    )
  } else if (said && range !== undefined) {
    const list = emptyList(range, period)
    empty = (
      <EmptyState
        title={list.title}
        description={list.why ?? undefined}
        headingLevel={3}
        className="border-0 p-3"
        action={list.book && book ? book : undefined}
      />
    )
  }

  const label = meetingsLabel(periodWords(shown.period))
  return (
    <div ref={view} data-slot="table-view" className="flex min-w-0 flex-col gap-3">
      <div className="@container">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:gap-x-2">
          {whose}
          <ChipGroup
            mode="one-or-none"
            // On a phone its chips and Sort share their rows, so the first meeting starts higher.
            className={onPhone ? 'contents' : undefined}
            aria-label={FILTER_LABEL}
            options={FILTER_OPTIONS}
            value={filter === null ? [] : [filter]}
            onChange={([next]) => {
              change({ filter: next ?? null })
            }}
          />
          {onPhone ? (
            <SortSelect
              sort={sort}
              onChange={(next) => {
                change({ sort: next })
              }}
            />
          ) : null}
          <span className="ml-auto flex items-center gap-4 text-caption text-muted-foreground max-sm:sr-only">
            <span role="status" className="whitespace-nowrap tabular-nums">
              {now === null ? '' : meetingCount(now.rows.length)}
            </span>
            <KeysHint move={MOVE_MEETINGS_HINT} className="@max-[58rem]:hidden" />
          </span>
        </div>
      </div>
      <ClientLines range={range} period={period} said={said} />
      {failed ? (
        failed
      ) : onPhone ? (
        empty !== null ? (
          <div className="rounded-lg border bg-card">{empty}</div>
        ) : (
          <TableCards
            label={label}
            rows={shown.rows}
            loading={loading}
            withWhose={who !== 'mine'}
            {...words}
          />
        )
      ) : (
        <div ref={table} onFocus={onFocus} className="@container">
          <RowContext value={words}>
            <DataTable
              label={label}
              columns={who === 'mine' ? COLUMNS : COLUMNS_WITH_WHOSE}
              data={shown.rows}
              getRowId={(item) => item.key}
              sorting={sorting}
              onSortingChange={onSortingChange}
              activeRowId={active}
              onActiveRowChange={moveTo}
              onOpenRow={open}
              loading={loading}
              empty={empty}
            />
          </RowContext>
        </div>
      )}
    </div>
  )
}
