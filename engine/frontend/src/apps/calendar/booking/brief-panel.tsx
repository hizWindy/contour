/**
 * The brief before a booked meeting (PLAN-V35 T6-7, choices 43 and 45), at
 * `/calendar?booking=<id>`: Today's "Brief" item opens it an hour before, and a booked event's
 * small card opens it at any time.
 *
 * It is built by code from saved data, with no AI, and says so. Top to bottom, in the order a
 * rep reads it on the way in: when and where, who is coming, the last contact and what was said,
 * what we promised (PLAN-V41 T3-3, the one part AI found), the deal, and the news since. Then the
 * pre-read, when one has started.
 *
 * - **Times** are in the booking's own time zone, as the week view's are.
 * - **Outlook's link** is the server's: an https address on one of Outlook's own hosts, or none.
 * - **A booking that is half-done** says so here too, with Finish; a cancelled one says so.
 * - **Move and Cancel** sit at the foot for a meeting still to come, each asking once. Both are off
 *   while a change to it is on its way (PLAN-V41 T1-2).
 * - **Every state:** a still skeleton after 200ms, a meeting that isn't mine or is gone in plain
 *   words, and a failed read with Try again.
 */
import { CalendarCheck, ExternalLink, TriangleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { isMissing } from '@/api/client'
import {
  useBookingBrief,
  useFinishBooking,
  type Booking,
  type BookingBrief,
} from '@/api/hooks/bookings'
import { preReadHref } from '@/apps/companies/meetings/params'
import { BriefNote, PromisesInBrief } from '@/apps/companies/promises/in-brief'
import { useCan, useCanWrite } from '@/auth/can'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'
import { toastProblem } from '@/lib/problems'
import { shortDay, wallTime } from '../time'
import { PanelShell } from './panel-shell'
import { SourceButton } from './source-button'
import {
  BRIEF_FAILED,
  BRIEF_TITLE,
  CANCEL_MEETING,
  CANCELLED_TITLE,
  FINISH,
  FINISHING,
  LAST_CONTACT,
  LOADING_BRIEF,
  MOVE,
  NEWS_SINCE,
  NEXT_STEP,
  NO_DEAL,
  NO_LAST_CONTACT,
  NO_NEWS,
  NOBODY_COMING,
  NOT_MINE_TITLE,
  NOT_MINE_WORDS,
  OPEN_IN_OUTLOOK,
  OPEN_PRE_READ,
  outcomeWords,
  PLACE_WORDS,
  startsIn,
  TALK_KIND,
  THE_DEAL,
  unfinishedWords,
  WHO_IS_COMING,
} from './words'

export interface BriefPanelProps {
  /** The booking whose brief shows. Null: closed. */
  bookingId: string | null
  onClose: () => void
  returnFocus?: () => HTMLElement | null
  /** Move and Cancel, for a meeting still to come. Left out: neither shows. */
  onMove?: (booking: Booking) => void
  onCancel?: (booking: Booking) => void
  /** What Move says while it is off: "Moving…". Null: it is on. */
  off?: string | null
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <h3 id={id} className="text-ui font-semibold text-foreground">
        {title}
      </h3>
      {children}
    </section>
  )
}

/** A moment's day in the booking's zone: "Wed 2 Dec". */
function dayOf(moment: string, zone: string): string {
  const wall = wallTime(moment, zone)
  return wall ? shortDay(wall.day) : ''
}

/** A plain date, like a deal's close date: "Mon 14 Dec". */
function plainDay(day: string | null): string | null {
  return day && /^\d{4}-\d{2}-\d{2}/.test(day) ? shortDay(day.slice(0, 10)) : null
}

function Brief({
  brief,
  onMove,
  onCancel,
  off,
}: Pick<BriefPanelProps, 'onMove' | 'onCancel'> & { brief: BookingBrief; off: string | null }) {
  const { booking, deal, last_contact: last, news, who } = brief
  const zone = booking.time_zone
  const canMeetings = useCan('companies.meetings')
  const canWrite = useCanWrite('calendar.book')
  const finish = useFinishBooking()
  const cancelled = booking.status === 'cancelled'
  const live = !cancelled && brief.starts_in_minutes !== null
  const where = [PLACE_WORDS[booking.place_kind], booking.place?.trim()].filter(Boolean).join(': ')
  const dealFacts = deal
    ? [
        deal.stage,
        deal.amount_aud ? formatMoney(deal.amount_aud, { currency: 'AUD', decimals: 0 }) : null,
        plainDay(deal.close_date) ? `closes ${plainDay(deal.close_date) ?? ''}` : null,
      ].filter(Boolean)
    : []
  return (
    <div className="flex flex-col gap-5 text-ui">
      {cancelled ? (
        <p className="flex items-start gap-2 rounded-lg border border-review bg-review-soft p-3 text-review-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="font-semibold">{CANCELLED_TITLE}</span>
        </p>
      ) : booking.needs_finish ? (
        <div
          data-slot="brief-unfinished"
          className="flex flex-col gap-2 rounded-lg border border-review bg-review-soft p-3 text-review-ink"
        >
          <p className="flex items-start gap-2">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{unfinishedWords(booking)}</span>
          </p>
          {canWrite ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={finish.isPending}
                onClick={() => {
                  finish.mutate(booking.id, { onError: toastProblem })
                }}
              >
                {finish.isPending ? FINISHING : FINISH}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <p className="font-semibold break-words text-foreground">{booking.title}</p>
        <p className="text-foreground tabular-nums">
          {booking.when_label}
          {cancelled ? null : (
            <span data-slot="brief-starts" className="text-muted-foreground">
              {' · '}
              {startsIn(brief.starts_in_minutes)}
            </span>
          )}
        </p>
        {where ? <p className="break-words text-muted-foreground">{where}</p> : null}
      </div>

      <Part title={WHO_IS_COMING}>
        {who.length === 0 ? (
          <p className="text-muted-foreground">{NOBODY_COMING}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {who.map((person) => (
              <li key={`${person.name}|${person.job_title ?? ''}`} className="break-words">
                <span className="font-semibold text-foreground">{person.name}</span>
                {person.job_title ? (
                  <span className="text-muted-foreground">, {person.job_title}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Part>

      <Part title={LAST_CONTACT}>
        {last ? (
          <>
            <p className="text-muted-foreground">
              {[
                TALK_KIND[last.kind],
                dayOf(last.at, zone),
                last.by ? `by ${last.by}` : null,
                outcomeWords(last.kind, last.outcome ?? null),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {last.title ? <p className="font-semibold break-words">{last.title}</p> : null}
            {last.said ? (
              <p className="max-w-prose break-words whitespace-pre-line text-foreground">
                {last.said}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-muted-foreground">{NO_LAST_CONTACT}</p>
        )}
      </Part>

      <PromisesInBrief company={booking.company} />

      <Part title={THE_DEAL}>
        {deal ? (
          <>
            <p className="font-semibold break-words text-foreground">{deal.name}</p>
            {dealFacts.length > 0 ? (
              <p className="text-muted-foreground tabular-nums">{dealFacts.join(' · ')}</p>
            ) : null}
            {deal.next_step ? (
              <p className="break-words text-foreground">
                <span className="text-muted-foreground">{NEXT_STEP}: </span>
                {deal.next_step}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-muted-foreground">{NO_DEAL}</p>
        )}
      </Part>

      <Part title={`${NEWS_SINCE} ${dayOf(brief.news_since, zone)}`}>
        {news.length === 0 ? (
          <p className="text-muted-foreground">{NO_NEWS}</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {news.map((item) => (
              <li key={`${item.found_at}|${item.words}`} className="break-words text-foreground">
                {item.words}
                <span className="text-muted-foreground">
                  {' · '}
                  {plainDay(item.on) ?? dayOf(item.found_at, zone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Part>

      <div className="flex flex-wrap items-center gap-2">
        {brief.meeting_form_id && canMeetings ? (
          <Button asChild variant="outline" size="sm">
            <Link to={preReadHref(brief.meeting_form_id)}>{OPEN_PRE_READ}</Link>
          </Button>
        ) : null}
        {booking.outlook_link ? (
          <Button asChild variant="outline" size="sm">
            <a href={booking.outlook_link} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden="true" />
              {OPEN_IN_OUTLOOK}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </Button>
        ) : null}
        {live && canWrite && onMove ? (
          <SourceButton
            off={off}
            onClick={() => {
              onMove(booking)
            }}
          >
            {MOVE}
          </SourceButton>
        ) : null}
        {live && canWrite && onCancel ? (
          <SourceButton
            off={off === null ? null : CANCEL_MEETING}
            onClick={() => {
              onCancel(booking)
            }}
          >
            {CANCEL_MEETING}
          </SourceButton>
        ) : null}
      </div>
      <BriefNote company={booking.company} />
    </div>
  )
}

export default function BriefPanel({
  bookingId,
  onClose,
  returnFocus,
  onMove,
  onCancel,
  off = null,
}: BriefPanelProps) {
  const read = useBookingBrief(bookingId)
  const open = bookingId !== null
  const brief = open ? read.data : undefined
  const body = !open ? null : brief ? (
    <Brief brief={brief} onMove={onMove} onCancel={onCancel} off={off} />
  ) : read.error && isMissing(read.error) ? (
    <EmptyState title={NOT_MINE_TITLE} description={NOT_MINE_WORDS} headingLevel={3} />
  ) : read.error ? (
    <ErrorState error={read.error} context={BRIEF_FAILED} onRetry={() => void read.refetch()} />
  ) : (
    <Pending label={LOADING_BRIEF}>
      <div className="flex flex-col gap-5">
        <SkeletonLines count={3} />
        <SkeletonLines count={2} />
        <SkeletonLines count={4} />
      </div>
    </Pending>
  )
  const name = brief?.booking.company?.name?.trim()
  return (
    <PanelShell
      open={open}
      onClose={onClose}
      slot="brief"
      icon={CalendarCheck}
      title={name ? `${BRIEF_TITLE}: ${name}` : BRIEF_TITLE}
      description={brief?.line}
      returnFocus={returnFocus}
    >
      {body}
    </PanelShell>
  )
}
