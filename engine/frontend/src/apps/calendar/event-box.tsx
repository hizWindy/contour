/**
 * One event on the Calendar look (PLAN-V35 T6-9): its box on the grid, its bar among the all-day
 * events, its line in Month, its words in the day list, and the small card that says everything
 * about it.
 *
 * - **A client meeting looks different by its words and its shape,** not by colour alone (PLAN-V41
 *   T2-2): a bar down its left side, an icon, its company first in semibold, and its one step in
 *   words ("To prepare"). Any other event is a plain box with its title, and no bar.
 * - **The other looks each have an icon and a word too:** a tentative event (a dashed edge and
 *   "Tentative") and one Outlook shows as free (an outline, quieter words and "Free").
 * - **A box shows what fits:** its name, then a second and a third line when it is tall enough.
 *   The whole of it is one press or Enter away, in a small card, and a screen reader hears it in
 *   one line.
 * - **Outlook's words are only ever text.** A title or a place is never read as a link or as code.
 * - **A meeting booked here** has its brief, Move and Cancel in its card (`BookedActions`), and in
 *   its row of the day list, where there is no card. An online one has "Join" too (T2-8). Any other
 *   client meeting has "Open". Each has its next step first, while there is something to do
 *   ("Draft it", "How did it go?").
 * - **One on its way** (PLAN-V41 T1-2) has the accent's tint too, with a dashed edge and "Booking…"
 *   or "Moving…": it isn't in Outlook yet. Its Move and Cancel are off until it is.
 */
import { Building2, Clock, MapPin } from 'lucide-react'
import { useId, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import { cn } from '@/lib/utils'
import { useEventActions } from './booking/event-actions'
import { SourceButton } from './booking/source-button'
import { eventName, eventSummary, whenWords } from './event-words'
import { joinMeeting } from './join'
import { JoinLink } from './join-link'
import { isClient, MARKS, marksOf, type WeekEvent } from './marks'
import { useMeetingActions } from './meeting-actions'
import { NextStep } from './next-step'
import { useDraftHere } from './use-next-step'
import { clientMeeting, OPEN, stepNote } from './view-words'
import { BOOKED_HERE, BRIEF, CANCEL_MEETING, MOVE } from './words'

/**
 * A booked meeting's buttons (PLAN-V35 T6-4 and T6-7): its brief, "Join" for an online one, and
 * Move and Cancel while it is still to come, for someone who may change bookings. Each of the two
 * asks once, in a box the Calendar tab holds. Nothing without a booking, or where no tab provides
 * the actions.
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
        <Link to={actions.briefHref(bookingId)} preventScrollReset onClick={onPress}>
          {BRIEF}
          {heard}
        </Link>
      </Button>
      {event.client ? (
        <JoinLink href={joinMeeting(event.client)} context={event.title} onPress={onPress} />
      ) : null}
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
 * "Open" on a client meeting that isn't my own booking (that one has its Brief): its panel, with
 * what we know of it. Nothing where no page provides it.
 */
function OpenMeeting({ item, onPress }: { item: MeetingRangeItem; onPress?: () => void }) {
  const actions = useMeetingActions()
  if (!actions) return null
  return (
    <Button asChild variant="outline" size="sm">
      <Link to={actions.hrefOf(item)} preventScrollReset onClick={onPress}>
        {OPEN}
        <span className="sr-only">: {item.title}</span>
      </Link>
    </Button>
  )
}

/** Its next step, while there is something to do for it. */
function ClientStep({ item, onPress }: { item: MeetingRangeItem; onPress?: () => void }) {
  const draftIt = useDraftHere(item)
  if (item.step === 'ready') return null
  return <NextStep item={item} draftIt={draftIt} context={item.title} onPress={onPress} />
}

/**
 * An event's buttons, in its small card and in its row of the day list: a client meeting's next
 * step first, then "Open", or my own booking's Brief, Move and Cancel. Nothing for any other event.
 */
export function EventButtons({
  event,
  onPress,
  className,
}: {
  event: WeekEvent
  /** Runs before a button's own work, like closing the small card it is in. */
  onPress?: () => void
  className?: string
}) {
  const { client } = event
  if (!client) return <BookedActions event={event} onPress={onPress} className={className} />
  return (
    <div data-slot="event-buttons" className={cn('flex flex-wrap gap-2 empty:hidden', className)}>
      <ClientStep item={client} onPress={onPress} />
      {client.booking_id === null ? <OpenMeeting item={client} onPress={onPress} /> : null}
      {/* On the same lines as the rest, so the small card isn't a button taller. */}
      <BookedActions event={event} onPress={onPress} className="contents" />
    </div>
  )
}

/**
 * The box's shape and colours: on its way, a client meeting (the bar down its left side), free, or
 * a plain event; tentative dashes its edge. The edge on every side comes first and the bar after
 * it, so the bar is kept.
 */
function look(event: WeekEvent): string {
  if (event.onItsWay) {
    return 'border border-dashed border-accent-strong bg-accent-soft text-accent-ink hover:border-accent-ink'
  }
  const edge = event.tentative ? 'border border-dashed border-input' : 'border border-transparent'
  if (isClient(event)) {
    return `${edge} border-l-3 border-l-accent-strong bg-accent-soft text-accent-ink hover:border-l-accent-ink`
  }
  if (!event.busy) {
    const line = event.tentative ? edge : 'border border-border'
    return `${line} bg-card text-muted-foreground hover:bg-muted`
  }
  return `${edge} bg-secondary text-foreground hover:bg-border`
}

/**
 * Everything about one event, in the small card a press opens. The card itself takes the focus as
 * it opens, and not its first button: that one's tooltip would open over the words, and take the
 * first Esc.
 */
function EventCard({
  event,
  zone,
  onClose,
}: {
  event: WeekEvent
  zone: string
  onClose: () => void
}) {
  const titleId = useId()
  const when = whenWords(event, zone)
  return (
    <PopoverContent
      align="start"
      aria-labelledby={titleId}
      className="w-80 max-w-[calc(100vw-2rem)] gap-3"
      onOpenAutoFocus={(opening) => {
        opening.preventDefault()
        if (opening.currentTarget instanceof HTMLElement) opening.currentTarget.focus()
      }}
    >
      <PopoverHeader>
        <PopoverTitle id={titleId} className="text-ui font-semibold break-words text-foreground">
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
        {event.client && !event.booked_here ? (
          <li className="flex items-start gap-2">
            <Building2
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 break-words">{clientMeeting(event.company_name)}</span>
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
                {event.client?.step === id ? stepNote(event.client) : words}
              </span>
            </li>
          )
        })}
      </ul>
      <EventButtons event={event} onPress={onClose} />
    </PopoverContent>
  )
}

/** The button every event is on a grid: it opens the event's card. */
export function EventButton({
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
          data-step={event.client?.step}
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

/** The first mark's icon, before the name. */
function MarkIcon({ event }: { event: WeekEvent }) {
  const first = marksOf(event)[0]
  if (first === undefined) return null
  const Icon = MARKS[first].icon
  return <Icon aria-hidden="true" className="size-3.5 shrink-0" />
}

/**
 * The first line of a box: its icon and its name. A client meeting is in semibold, so it reads
 * apart from the rest without its colour. `before` and `after` are quieter words on the same line:
 * a start in Month, and a step in a box with no room for a second line.
 */
export function NameLine({
  event,
  before,
  after,
}: {
  event: WeekEvent
  before?: string
  after?: string
}) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <MarkIcon event={event} />
      <span className="truncate">
        {before ? `${before} ` : null}
        <span className={cn((isClient(event) || event.onItsWay) && 'font-semibold')}>
          {eventName(event)}
        </span>
        {after ? `, ${after}` : null}
      </span>
    </span>
  )
}

/** How many lines of words fit a box this tall: one for half an hour, two for an hour. */
function linesFor(heightPx: number): number {
  return Math.max(1, Math.floor((heightPx - 4) / 18))
}

/** The lines under the name, the one that matters most first. */
function linesUnder(event: WeekEvent, times: string): (string | null)[] {
  // One on its way says so first, and a client meeting its step, or its company when nobody has
  // asked for steps. Any other event says its times, then its place.
  if (event.onItsWay) return [MARKS[event.onItsWay].label, times, event.place]
  if (event.client) {
    const title = eventName(event) === event.title ? null : event.title
    return [MARKS[event.client.step].label, times, title, event.place]
  }
  if (event.booked_here) return [event.company_name ?? BOOKED_HERE, times, event.place]
  return [times, event.place]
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
  const shown = linesUnder(event, times)
    .filter((line): line is string => Boolean(line))
    .slice(0, lines - 1)
  const step = event.client && !event.onItsWay ? MARKS[event.client.step].label : undefined
  return (
    <li className="absolute pr-0.5 pb-px" style={style}>
      <EventButton event={event} zone={zone} className="h-full py-0.5">
        <NameLine event={event} after={lines === 1 ? step : undefined} />
        {shown.map((line, index) => (
          <span key={index} className="truncate">
            {line}
          </span>
        ))}
      </EventButton>
    </li>
  )
}

/** An all-day event's bar, over its days. `style` places it in the grid's columns. */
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
        <NameLine event={event} />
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
                event.client?.step === id && 'font-semibold text-foreground',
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
