/**
 * One meeting on Meetings (PLAN-V17 "The screens", part 5): when, the company, the title, Teams or
 * in person, then one status and one button (`row-parts.tsx`). A list used all day barely moves
 * (principles 02 #20), so a row never fades, slides or glides: a new status simply shows.
 *
 * - **Needs pre-read:** "Draft it" starts the form, then the pre-read's page opens. While the
 *   server answers, the row already says "Drafting". If it says no, the row goes back and a toast
 *   says why (`use-draft-it.ts`).
 * - **Drafting, Sent, Draft failed:** "Open". **Draft ready:** "Check and send". Both open the
 *   pre-read's page.
 * - **A past meeting** says whether what was said is logged, with "Log meeting" (T3-11), which
 *   opens the transcript box (`log-meeting.tsx`). It stays after the notes are logged, for a second
 *   part of the meeting. One typed in with New pre-read isn't in HubSpot, so it has no notes to
 *   log: it says where its pre-read stands, with "Open".
 * - **A cancelled meeting** says "Cancelled", dimmed with the quieter text colour, never lower
 *   opacity, so every line stays readable (as a card left out of a batch is). It keeps "Open"
 *   while it has a pre-read.
 * - **Whose it is** (PLAN-V18 T2-3): on All and My team, the rep's own meetings carry a small
 *   "You" mark, and the others name their owner, as our copy of HubSpot names them (`owner_name`,
 *   T3-11). Nothing shows when the server doesn't know. My meetings are all the rep's, so they say
 *   nothing about it.
 * - **Booked here** (PLAN-V35 T6-7): a meeting booked in Contour's Calendar carries a small
 *   "Booked here" mark, the same calendar with a tick as in the week view (`booked_here`).
 * - **A meeting that comes with a read of HubSpot** (Sync) fades and rises 4px once (`fresh`). No
 *   other row ever moves.
 * - **A row with a button is clickable** (Al-khair's ask, 20 Dec 2026, waiting for his look): the
 *   pointer, the row's hover tint and a chevron at its end say so, and a click anywhere on it
 *   does what its one button does (`data-row-action`). It is the mouse's way in, as a deal's row
 *   is; the keyboard and a screen reader have the button itself. A row with no button looks and
 *   acts as before.
 * - **Under it, what it can open** (PLAN-V41 T3-3 and T3-4, `row-more.tsx`): "2 promises" and
 *   "Thank-you email". A click in there is its own, never the row's.
 *
 * Each button's name ends with the meeting ("Draft it: Sample Logistics Pty Ltd, 10:00 am") for a
 * screen reader, which hears many such buttons in a list.
 */
import { CalendarCheck, ChevronRight, MapPin, UserRound, Video } from 'lucide-react'
import { m } from 'motion/react'
import type { MouseEvent, ReactNode } from 'react'
import type { MeetingItem, MeetingWho } from '@/api/types'
import { BOOKED_HERE } from '@/apps/calendar/words'
import { springs, useStill } from '@/components/motion'
import { cn } from '@/lib/utils'
import { ROW_MORE, RowMore } from './row-more'
import { ROW_ACTION, RowAction, StatusLine } from './row-parts'
import { rowStatus, type RowStatus } from './rows'
import { useDraftIt } from './use-draft-it'
import { whereWords, WHOSE, YOU } from './words'

export interface MeetingRowProps {
  item: MeetingItem
  /** When it is, as its group writes it: "10:00 am", "Thu, 10:00 am", "Yesterday, 4:00 pm". */
  when: string
  past: boolean
  /** Whose meetings the list shows: on All and My team, the row says whose it is. */
  who: MeetingWho
  /** It came with a read of HubSpot just now: it fades in once. */
  fresh?: boolean
  /** A link asked for its thank-you email, which opens by itself. */
  thankYouAsked?: string | null
  /** "Log meeting" on a past meeting. Left out: call notes are off, and there is none. */
  onLogMeeting?: (item: MeetingItem) => void
}

/** Whose meeting it is, for All and My team: "You", its owner's name, or nothing when not known. */
function whoseWords(item: MeetingItem, who: MeetingWho): string | null {
  if (who === 'mine') return null
  if (item.mine) return YOU
  return item.owner_name?.trim() || null
}

interface RowShellProps {
  'data-slot': string
  'data-status': RowStatus
  className: string
  onClick: (event: MouseEvent<HTMLLIElement>) => void
  children: ReactNode
}

/** What a click on the row leaves alone: its buttons, a link, and what it opened under itself. */
const NOT_THE_ROW = `a, button, [data-slot="${ROW_MORE}"]`

/**
 * A click on the row, but not on its button or a link: the row's one button does its work (Draft
 * it, Open, Check and send, Log meeting). Text being selected isn't a click.
 */
function clickRow(event: MouseEvent<HTMLLIElement>): void {
  if ((event.target as Element).closest(NOT_THE_ROW)) return
  if (window.getSelection()?.type === 'Range') return
  event.currentTarget.querySelector<HTMLElement>(`[${ROW_ACTION}]`)?.click()
}

/**
 * Only a row with a button looks clickable: the pointer, the hover tint and the chevron (its
 * `group`'s). `has-[]` reads whether the button is there, so the row and the button never disagree.
 */
const CLICKABLE =
  'group/meeting transition-colors has-[[data-row-action]]:cursor-pointer has-[[data-row-action]]:hover:bg-muted/60'

/** The row itself: a plain list item, or one that fades and rises once as it comes. */
function RowShell({ fresh, ...props }: { fresh: boolean } & RowShellProps) {
  const still = useStill()
  if (fresh && !still) {
    return (
      <m.li
        {...props}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springs.smooth}
      />
    )
  }
  return <li {...props} />
}

export function MeetingRow({
  item,
  when,
  past,
  who,
  fresh = false,
  thankYouAsked = null,
  onLogMeeting,
}: MeetingRowProps) {
  const draftIt = useDraftIt(item)
  const { meeting } = item
  // "Draft it" shows its result at once: the row says Drafting while the server answers.
  const status: RowStatus = draftIt.pending ? 'drafting' : rowStatus(item, past)
  const cancelled = status === 'cancelled'
  // Teams, Zoom, Google Meet or In person; nothing when it isn't known.
  const where = whereWords(meeting)
  const WhereIcon = meeting.where === 'online' ? Video : MapPin
  const owner = whoseWords(item, who)

  return (
    // A click on the row is the mouse's way in; the keyboard has the row's button.
    <RowShell
      fresh={fresh}
      data-slot="meeting-row"
      data-status={status}
      onClick={clickRow}
      className={cn(
        'flex flex-col gap-2 px-4 py-3 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center sm:gap-x-4 sm:gap-y-1',
        CLICKABLE,
      )}
    >
      <p
        className={cn(
          'text-ui tabular-nums',
          cancelled ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {when}
      </p>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p
          className={cn(
            'font-semibold break-words',
            cancelled ? 'text-muted-foreground' : 'text-foreground',
          )}
        >
          {item.company_name}
        </p>
        {meeting.title.trim() ? (
          <p
            className={cn(
              'line-clamp-1 break-words',
              cancelled ? 'text-muted-foreground' : 'text-foreground',
            )}
          >
            {meeting.title}
          </p>
        ) : null}
        {where || owner || item.booked_here ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
            {where ? (
              <span className="flex items-center gap-1.5">
                <WhereIcon aria-hidden="true" className="size-3.5 shrink-0" />
                {where}
              </span>
            ) : null}
            {item.booked_here ? (
              <span data-slot="booked-here" className="flex items-center gap-1.5">
                <CalendarCheck aria-hidden="true" className="size-3.5 shrink-0" />
                {BOOKED_HERE}
              </span>
            ) : null}
            {owner ? (
              <span
                data-slot="meeting-owner"
                data-you={owner === YOU && item.mine ? true : undefined}
                className="flex min-w-0 items-center gap-1.5"
              >
                <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="sr-only">{WHOSE} </span>
                <span className="break-words">{owner}</span>
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:w-80 sm:shrink-0 sm:flex-nowrap">
        <StatusLine status={status} form={item.form} />
        <span className="flex shrink-0 items-center gap-2">
          <RowAction
            item={item}
            status={status}
            past={past}
            draftIt={draftIt}
            context={`: ${item.company_name}, ${when}`}
            onLogMeeting={onLogMeeting}
          />
          {/* The row opens something: shown only beside a button, as a list on a phone shows it. */}
          <ChevronRight
            aria-hidden="true"
            data-slot="row-chevron"
            className="hidden size-4 shrink-0 text-muted-foreground group-has-[[data-row-action]]/meeting:block"
          />
        </span>
      </div>
      <RowMore item={item} thankYouAsked={thankYouAsked} />
    </RowShell>
  )
}
