/**
 * "Deals with no next meeting" (PLAN-V41 T2-10, choices 17 and 27), at
 * `/calendar?deals=no-next-meeting`: my open deals whose company has no meeting ahead, at most 5 and
 * the soonest to close first, each with a free time of mine and "Book". The line at the top of
 * Calendar opens it. A panel beside the days on a laptop, and a sheet from the bottom on a phone.
 *
 * - **"Book" opens the booking card filled in:** the company, the person when there is only one, the
 *   deal and the time. The list stays under it, for the next one.
 * - **A deal that is being booked** is off and says "Booking…", and so is another deal of the same
 *   company: one meeting takes them all off the list (`SourceButton`, so a second press can't book
 *   twice). A card of this deal's that waits, to be fixed or because its tab was closed, opens again.
 * - **It leaves the list once its meeting is booked:** the list is asked for again by itself
 *   (`no-next-meeting.ts`), and the focus goes to the next deal.
 * - **Without free times** the deals still come, with why in one line over them. Not connected, that
 *   line has "Connect Outlook" in place of each "Book". When Outlook didn't answer, "Book" still
 *   opens the card, and it asks for the time.
 * - **A Viewer** reads the list, and is told that they can't book.
 * - **Every state:** a still shape after 200ms, nothing to book, why there is no list (in the
 *   server's words), a failed read with Try again, and someone without the Deals tick, told who to
 *   ask.
 */
import { Briefcase, CalendarX2 } from 'lucide-react'
import { Suspense, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useNoNextMeeting, type DealTimes, type DealToMeet } from '@/api/hooks/no-next-meeting'
import { noAccessWords, useCan, useCanWrite, usePlatformAdminName } from '@/auth/can'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Money } from '@/components/money'
import { dealPageHref } from '@/components/next-step/steps'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { closeWords, DEALS } from '@/apps/deals/words'
import { useHandFocus } from './booking/hand-focus'
import { BookingDialog } from './booking/late'
import { openAgain, useOnItsWay } from './booking/on-its-way'
import { PanelShell } from './booking/panel-shell'
import { SourceButton } from './booking/source-button'
import { hubspotIdOf, type BookingStart } from './booking/start'
import { warmBooking } from './booking/warm'
import { isUnderway, offWords, waitsForOpen, type OnItsWay } from './booking/way'
import { NOTE_BOOKED, TRY_AGAIN } from './booking/words'
import { ConnectButton } from './connect'
import {
  bookDeal,
  closeFirst,
  DEALS_FAILED,
  dealsSentence,
  LOADING_DEALS,
  NO_NEXT_MEETING,
  NOTHING_TO_BOOK,
  NOTHING_TO_BOOK_WHY,
  SEE_ALL_DEALS,
  TIMES_ARE_FREE,
} from './no-next-meeting-words'
import { BOOK, CONNECT_OUTLOOK } from './view-words'

/** The deal a "Book" is for, so the focus can find it again. */
const DEAL = 'data-book-deal'

/** A new meeting with this deal's company, as its card has it now, whatever page it came from. */
function isWith({ moving, fields, check }: OnItsWay, deal: DealToMeet): boolean {
  return !moving && (fields.companyId ?? check?.company?.id) === deal.company_key
}

/** What a deal's "Book" says while it is off. Null: it is on. */
function offFor(ways: readonly OnItsWay[], deal: DealToMeet): string | null {
  const here = ways.filter((way) => isWith(way, deal))
  const going = here.find(isUnderway)
  if (going) return offWords(going)
  // Booked, and still in the list until the list is read again.
  return here.some(({ phase }) => phase === 'booked' || phase === 'finish') ? NOTE_BOOKED : null
}

/** Where the focus goes from a deal that leaves the list: the next one's "Book", else the panel. */
function nextBook(gone: HTMLElement): HTMLElement | null {
  const row = gone.closest('li')
  for (const other of [row?.nextElementSibling, row?.previousElementSibling]) {
    const button = other?.querySelector<HTMLElement>(`[${DEAL}]`)
    if (button) return button
  }
  return gone.closest<HTMLElement>('[role="dialog"]')
}

function BookButton({
  deal,
  off,
  onPress,
}: {
  deal: DealToMeet
  off: string | null
  onPress: () => void
}) {
  const ref = useHandFocus<HTMLButtonElement>(nextBook)
  return (
    <SourceButton
      ref={ref}
      off={off}
      aria-label={
        off === null ? bookDeal(deal.company_name, deal.time?.label) : `${off} ${deal.company_name}`
      }
      aria-haspopup="dialog"
      {...{ [DEAL]: deal.deal_id }}
      onPointerEnter={warmBooking}
      onFocus={warmBooking}
      onClick={onPress}
    >
      {BOOK}
    </SourceButton>
  )
}

/** One deal: what it is, then the free time and its button. With no time, the button sits higher. */
function Deal({ deal, today, action }: { deal: DealToMeet; today: string; action: ReactNode }) {
  const close = closeWords(deal.close_date, today)
  const facts = [deal.company_name, deal.stage?.trim(), close.overdue ? null : close.words]
  return (
    <li
      data-slot="deal-to-meet"
      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4 first:pt-0 last:pb-0"
    >
      <h3 className={cn('min-w-0', deal.amount_aud === null && 'col-span-2')}>
        <Link
          to={dealPageHref(deal.deal_id)}
          className="inline-flex max-w-full items-center rounded-sm font-semibold text-foreground underline decoration-input underline-offset-4 hover:decoration-current touch:min-h-11"
        >
          <span className="min-w-0 break-words">{deal.name}</span>
        </Link>
      </h3>
      {deal.amount_aud === null ? null : (
        <Money value={deal.amount_aud} currency="AUD" decimals={0} />
      )}
      <div
        className={cn(
          'flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground',
          (deal.time || !action) && 'col-span-2',
        )}
      >
        <span className="min-w-0 break-words">{facts.filter(Boolean).join(' · ')}</span>
        {close.overdue ? (
          <Badge variant="destructive">
            <CalendarX2 aria-hidden="true" />
            {close.words}
          </Badge>
        ) : null}
      </div>
      {deal.time ? (
        <span className="mt-1 text-foreground tabular-nums">{deal.time.label}</span>
      ) : null}
      {action ? <div className={cn('justify-self-end', deal.time && 'mt-1')}>{action}</div> : null}
    </li>
  )
}

/** What the times are, once for all of them. Or why there are none, and what to do about it. */
function TimesNote({
  times,
  mayBook,
  busy,
  onRetry,
}: {
  times: DealTimes
  mayBook: boolean
  busy: boolean
  onRetry: () => void
}) {
  const words = times.sentence ?? (times.state === 'connected' ? TIMES_ARE_FREE : null)
  if (!words) return null
  const connect = times.state === 'not_connected' || times.state === 'reconnect'
  return (
    <div
      data-slot="times-note"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-muted-foreground"
    >
      <p className="min-w-0 flex-1 basis-60 text-pretty">{words}</p>
      {connect && mayBook ? (
        <ConnectButton variant="outline" size="sm" label={CONNECT_OUTLOOK} />
      ) : times.state === 'failed' ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={busy || undefined}
          className="aria-disabled:opacity-50"
          onClick={() => {
            if (!busy) onRetry()
          }}
        >
          {TRY_AGAIN}
        </Button>
      ) : null}
    </div>
  )
}

export interface NoNextMeetingPanelProps {
  open: boolean
  /** Today, in this person's time zone: what a close date counts from. */
  today: string
  onClose: () => void
  returnFocus?: () => HTMLElement | null
}

export default function NoNextMeetingPanel({
  open,
  today,
  onClose,
  returnFocus,
}: NoNextMeetingPanelProps) {
  const allowed = useCan('companies.deals')
  const mayBook = useCanWrite('calendar.book')
  const adminName = usePlatformAdminName()
  const query = useNoNextMeeting(open && allowed)
  const ways = useOnItsWay()
  const [start, setStart] = useState<BookingStart | null>(null)
  // Once opened, the card stays mounted, so it can slide shut and hand the focus back.
  const [opened, setOpened] = useState(false)
  const pressed = useRef<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const list = query.data
  const times = list?.times ?? null
  // Outlook that isn't connected can't book. One that didn't answer may by the time it is pressed.
  const offers = mayBook && (times?.state === 'connected' || times?.state === 'failed')

  const book = (deal: DealToMeet): void => {
    // This deal's own card waits: that one opens, with what was typed and its key.
    const waits = ways.findLast(
      (way) => waitsForOpen(way) && way.start.dealId === deal.deal_id && isWith(way, deal),
    )
    if (openAgain(waits ?? null)) return
    pressed.current = deal.deal_id
    setOpened(true)
    setStart({
      source: 'calendar',
      companyId: hubspotIdOf(deal.company_key),
      companyName: deal.company_name,
      contactId: deal.contact_id,
      dealId: deal.deal_id,
      startsAt: deal.time?.starts_at ?? null,
      minutes: times?.minutes ?? null,
      placeKind: 'their_office',
    })
  }
  // The deal that was pressed, if it is still on the list; else the panel itself.
  const backToDeal = (): HTMLElement | null => {
    const again = pressed.current
      ? box.current?.querySelector<HTMLElement>(`[${DEAL}="${CSS.escape(pressed.current)}"]`)
      : null
    return again ?? box.current?.closest<HTMLElement>('[role="dialog"]') ?? null
  }

  let body: ReactNode
  if (!allowed) {
    body = <p className="text-foreground">{noAccessWords(DEALS, adminName)}</p>
  } else if (list && list.state !== 'ready') {
    body = <p className="text-pretty text-foreground">{list.sentence}</p>
  } else if (list && list.items.length === 0) {
    body = <EmptyState title={NOTHING_TO_BOOK} description={NOTHING_TO_BOOK_WHY} headingLevel={3} />
  } else if (list) {
    const shown = list.items.length
    const more = list.total > shown
    body = (
      <>
        <div className="flex flex-col gap-3">
          <p className="text-body text-pretty text-foreground">
            {dealsSentence(list.total, list.days_ahead)}
            {more ? ` ${closeFirst(shown)}` : null}
          </p>
          {times ? (
            <TimesNote
              times={times}
              mayBook={mayBook}
              busy={query.isFetching}
              onRetry={() => void query.refetch()}
            />
          ) : null}
        </div>
        <ul aria-label={NO_NEXT_MEETING} className="flex flex-col divide-y border-t pt-5">
          {list.items.map((deal) => (
            <Deal
              key={deal.deal_id}
              deal={deal}
              today={today}
              action={
                offers ? (
                  <BookButton
                    deal={deal}
                    off={offFor(ways, deal)}
                    onPress={() => {
                      book(deal)
                    }}
                  />
                ) : null
              }
            />
          ))}
        </ul>
        {more ? (
          <Link
            to="/deals"
            className="flex w-fit items-center rounded-sm text-link underline-offset-4 hover:underline touch:min-h-11"
          >
            {SEE_ALL_DEALS}
          </Link>
        ) : null}
      </>
    )
  } else if (query.isError) {
    body = (
      <ErrorState error={query.error} context={DEALS_FAILED} onRetry={() => void query.refetch()} />
    )
  } else {
    body = (
      <Pending label={LOADING_DEALS}>
        <div className="flex flex-col gap-5">
          <SkeletonLines count={1} />
          <SkeletonLines count={3} />
          <SkeletonLines count={3} />
          <SkeletonLines count={3} />
        </div>
      </Pending>
    )
  }
  return (
    <PanelShell
      open={open}
      onClose={onClose}
      slot="no-next-meeting"
      icon={Briefcase}
      title={NO_NEXT_MEETING}
      returnFocus={returnFocus}
    >
      <div ref={box} className="flex flex-col gap-5 text-ui">
        {body}
      </div>
      <Suspense fallback={null}>
        {opened ? (
          <BookingDialog
            start={start}
            returnFocus={backToDeal}
            onClose={() => {
              setStart(null)
            }}
          />
        ) : null}
      </Suspense>
    </PanelShell>
  )
}
