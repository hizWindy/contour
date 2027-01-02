/**
 * One event on the week view (PLAN-V35 T6-9): its box on the grid, its bar among the all-day
 * events, its row in the day list, and the small card that says everything about it.
 *
 * - **Four looks, each with an icon and a word,** never colour alone: a client meeting booked
 *   here (the accent's tint, a calendar with a tick, "Booked here" and the client), a plain
 *   Outlook event (Stone), a tentative one (a dashed edge and "Tentative") and one Outlook shows
 *   as free (an outline, quieter words and "Free").
 * - **A box shows what fits:** its title, then a second and a third line when it is tall enough.
 *   The whole of it is one press or Enter away, in a small card, and a screen reader hears it in
 *   one line.
 * - **Outlook's words are only ever text.** A title or a place is never read as a link or as code.
 * - **A meeting booked here** has its brief, Move and Cancel in its card (`BookedActions`), and in
 *   its row of the day list, where there is no card.
 * - **One on its way** (PLAN-V41 T1-2) has the accent's tint too, with a dashed edge and "Booking…"
 *   or "Moving…": it isn't in Outlook yet. Its Move and Cancel are off until it is.
 */
import { Clock, MapPin } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useEventActions } from './booking/event-actions'
import { SourceButton } from './booking/source-button'
import { eventSummary, whenWords } from './event-words'
import { MARKS, marksOf, type WeekEvent } from './marks'
import { BOOKED_HERE, BRIEF, CANCEL_MEETING, MOVE } from './words'

/**
 * A booked meeting's buttons (PLAN-V35 T6-4 and T6-7): its brief, and Move and Cancel while it is
 * still to come, for someone who may change bookings. Each of the two asks once, in a box the
 * Calendar tab holds. Nothing without a booking, or where no tab provides the actions.
 */
export function BookedActions({
  event,
  onPress,
  className,
}: {
  event: WeekEvent
  /** Runs before a button's own work, like closing the small card it is in. */
  onPress?: () => void
  className?: string
}) {
  const actions = useEventActions()
  const bookingId = event.booking_id
  if (!actions || !event.booked_here || !bookingId) return null
  // A meeting that has ended can't be moved or cancelled.
  const ahead = Date.parse(event.ends_at) > actions.now
  const off = actions.offWords(bookingId)
  const heard = <span className="sr-only">: {event.title}</span>
  return (
    <div data-slot="booked-actions" className={cn('flex flex-wrap gap-2', className)}>
      <Button asChild variant="outline" size="sm">
        <Link to={actions.briefHref(bookingId)} onClick={onPress}>
          {BRIEF}
          {heard}
        </Link>
      </Button>
      {actions.canWrite && ahead ? (
        <>
          <SourceButton
            off={off}
            aria-label={off === null ? undefined : `${off}: ${event.title}`}
            onClick={() => {
              onPress?.()
              actions.move(bookingId, event.id)
            }}
          >
            {MOVE}
            {heard}
          </SourceButton>
          <SourceButton
            off={off === null ? null : CANCEL_MEETING}
            aria-label={off === null ? undefined : `${CANCEL_MEETING}: ${event.title}`}
            onClick={() => {
              onPress?.()
              actions.cancel(bookingId, event.id)
            }}
          >
            {CANCEL_MEETING}
            {heard}
          </SourceButton>
        </>
      ) : null}
    </div>
  )
}

/**
 * The box's colours: on its way, booked here, free, or a plain Outlook event; tentative dashes its
 * edge. The edge on every side comes first and the left bar after it, so the bar is kept.
 */
function look(event: WeekEvent): string {
  if (event.onItsWay) {
    return 'border border-dashed border-accent-strong bg-accent-soft text-accent-ink hover:border-accent-ink'
  }
  const edge = event.tentative ? 'border border-dashed border-input' : 'border border-transparent'
  if (event.booked_here) {
    return `${edge} border-l-2 border-l-accent-strong bg-accent-soft text-accent-ink hover:border-l-accent-ink`
  }
  if (!event.busy) {
    const line = event.tentative ? edge : 'border border-border'
    return `${line} bg-card text-muted-foreground hover:bg-muted`
  }
  return `${edge} border-l-2 border-l-muted-foreground bg-secondary text-foreground hover:bg-border`
}

/** Everything about one event, in the small card a press opens. */
function EventCard({
  event,
  zone,
  onClose,
}: {
  event: WeekEvent
  zone: string
  onClose: () => void
}) {
  const when = whenWords(event, zone)
  return (
    <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] gap-3">
      <PopoverHeader>
        <PopoverTitle className="text-ui font-semibold break-words text-foreground">
          {event.title}
        </PopoverTitle>
      </PopoverHeader>
      <ul className="flex flex-col gap-2 text-ui text-foreground">
        {when ? (
          <li className="flex items-start gap-2">
            <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>{when}</span>
          </li>
        ) : null}
        {event.place ? (
          <li className="flex items-start gap-2">
            <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words">{event.place}</span>
          </li>
        ) : null}
        {marksOf(event).map((id) => {
          const { icon: Icon, label, words } = MARKS[id]
          return (
            <li key={id} className="flex items-start gap-2">
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-words">
                <span className="font-semibold">{label}</span>
                {id === 'booked' && event.company_name
                  ? ` for ${event.company_name}. `
                  : event.onItsWay === id
                    ? ' '
                    : '. '}
                {words}
              </span>
            </li>
          )
        })}
      </ul>
      <BookedActions event={event} onPress={onClose} />
    </PopoverContent>
  )
}

/** The button every event is on the grid: it opens the event's card. */
function EventButton({
  event,
  zone,
  className,
  children,
}: {
  event: WeekEvent
  zone: string
  className?: string
  children: ReactNode
}) {
  const summary = eventSummary(event, zone)
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-calendar-event=""
          data-event-id={event.id}
          data-booked={event.booked_here ? '' : undefined}
          data-on-its-way={event.onItsWay}
          data-tentative={event.tentative ? '' : undefined}
          data-free={event.busy ? undefined : ''}
          aria-label={summary}
          title={summary}
          className={cn(
            'relative flex w-full min-w-0 scroll-mt-28 scroll-mb-4 flex-col overflow-hidden rounded-md px-1.5 text-left text-caption transition-colors duration-150 focus-visible:z-10',
            look(event),
            className,
          )}
        >
          {children}
        </button>
      </PopoverTrigger>
      <EventCard
        event={event}
        zone={zone}
        onClose={() => {
          setOpen(false)
        }}
      />
    </Popover>
  )
}

/** The first mark's icon, before the title. */
function MarkIcon({ event }: { event: WeekEvent }) {
  const first = marksOf(event)[0]
  if (first === undefined) return null
  const Icon = MARKS[first].icon
  return <Icon aria-hidden="true" className="size-3.5 shrink-0" />
}

/** How many lines of words fit a box this tall: one for half an hour, two for an hour. */
function linesFor(heightPx: number): number {
  return Math.max(1, Math.floor((heightPx - 4) / 18))
}

/** A timed event's box on the grid. `style` places it; `heightPx` says how many lines fit. */
export function EventBox({
  event,
  zone,
  times,
  heightPx,
  style,
}: {
  event: WeekEvent
  zone: string
  /** This day's times, like "10:00 to 11:00 am". */
  times: string
  heightPx: number
  style: CSSProperties
}) {
  const lines = linesFor(heightPx)
  // One on its way says so first, and a booked meeting its client. Any other event says its times,
  // then its place.
  const more = event.onItsWay
    ? [MARKS[event.onItsWay].label, times, event.place]
    : event.booked_here
      ? [event.company_name ?? BOOKED_HERE, times, event.place]
      : [times, event.place]
  const shown = more.filter((line): line is string => Boolean(line)).slice(0, lines - 1)
  return (
    <li className="absolute pr-0.5 pb-px" style={style}>
      <EventButton event={event} zone={zone} className="h-full py-0.5">
        <span className="flex min-w-0 items-center gap-1">
          <MarkIcon event={event} />
          <span className="truncate font-semibold">{event.title}</span>
        </span>
        {shown.map((line, index) => (
          <span key={index} className="truncate">
            {line}
          </span>
        ))}
      </EventButton>
    </li>
  )
}

/** An all-day event's bar, over its days. `style` places it in the week's seven columns. */
export function AllDayBox({
  event,
  zone,
  style,
}: {
  event: WeekEvent
  zone: string
  style: CSSProperties
}) {
  return (
    <li className="min-w-0 px-0.5" style={style}>
      <EventButton event={event} zone={zone} className="h-6 justify-center">
        <span className="flex min-w-0 items-center gap-1">
          <MarkIcon event={event} />
          <span className="truncate font-semibold">{event.title}</span>
        </span>
      </EventButton>
    </li>
  )
}

/** An event's marks as words with their icons, for the day list, where there is room. */
export function MarkLine({ event }: { event: WeekEvent }) {
  const marks = marksOf(event)
  if (marks.length === 0) return null
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted-foreground">
      {marks.map((id) => {
        const { icon: Icon, label } = MARKS[id]
        return (
          <span key={id} className="inline-flex min-w-0 items-center gap-1">
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            <span
              className={cn(
                'shrink-0 whitespace-nowrap',
                (id === 'booked' || event.onItsWay === id) && 'font-semibold text-accent-ink',
              )}
            >
              {label}
            </span>
            {id === 'booked' && event.company_name ? (
              <span className="min-w-0 break-words">for {event.company_name}</span>
            ) : null}
          </span>
        )
      })}
    </span>
  )
}
