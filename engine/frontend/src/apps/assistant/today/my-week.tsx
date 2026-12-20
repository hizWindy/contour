/**
 * My week (PLAN-V33 T4-3, choice 24): my calls this week and my first meetings this month, against
 * the targets for the BD team, and the tasks I ticked done today. My own numbers only: the server
 * sends no one else's, and there is never a ranking.
 *
 * - **First on Today, on a laptop and a tablet** (20 Dec 2026, Al-khair's ask, waiting for his
 *   look): a slim strip above Next up, the whole width, so the week's numbers are the first thing
 *   read. Once the strip has room (48rem), its title and its numbers sit on one line; narrower, the
 *   numbers are one under the other beside the title.
 * - **On a phone, under Next up** (20 Dec 2026, Al-khair's second ask that day, waiting for his
 *   look): a tile like Tasks and Waiting on you, its title on top and its numbers one under the
 *   other, first of the number tiles and the whole width. At the top of a phone it came before
 *   the one thing to do, and pushed Next up's main button under Speak on a small phone.
 * - **The number is big,** its words after it: "12 of 14 calls this week". With no target (not in
 *   the BD team), "12 calls this week".
 * - **Tasks done today** shows only when HubSpot counted them.
 * - **No numbers** (sign-in off, no HubSpot user, or they couldn't be read): it goes (TBC).
 */
import { CalendarCheck, CircleCheck, Phone, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import type { TodayWeek } from '@/api/types'
import { cn } from '@/lib/utils'
import { Tile } from './tile'
import { callsWeekWords, firstMeetingsWords, MY_WEEK, tasksDoneWords } from './words'

interface WeekLine {
  id: string
  icon: LucideIcon
  words: string
  /** How many: shown big at the start of the words. */
  count: number
}

/** My week's lines, in order. */
function weekLines(week: TodayWeek): WeekLine[] {
  const lines: WeekLine[] = [
    {
      id: 'calls',
      icon: Phone,
      count: week.calls,
      words: callsWeekWords(week.calls, week.calls_target),
    },
    {
      id: 'first-meetings',
      icon: CalendarCheck,
      count: week.first_meetings,
      words: firstMeetingsWords(week.first_meetings, week.first_meetings_target),
    },
  ]
  if (week.tasks_done_today !== null) {
    lines.push({
      id: 'tasks-done',
      icon: CircleCheck,
      count: week.tasks_done_today,
      words: tasksDoneWords(week.tasks_done_today),
    })
  }
  return lines
}

/** The numbers, the same in the strip and in the tile: only the list's own layout differs. */
function WeekList({ week, className }: { week: TodayWeek; className: string }) {
  return (
    <ul className={className}>
      {weekLines(week).map((line) => {
        const Icon = line.icon
        const number = String(line.count)
        // The words start with the number: it shows big, the rest after it.
        const rest = line.words.slice(number.length)
        return (
          <li
            key={line.id}
            data-week-line={line.id}
            className="flex min-w-0 items-start gap-2 text-ui text-muted-foreground"
          >
            {/* Level with the first line, if the words ever wrap. */}
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">
              <span className="text-section leading-5 font-semibold text-foreground tabular-nums">
                {number}
              </span>
              {rest}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function MyWeekTile({
  week,
  strip = false,
  className,
}: {
  week: TodayWeek
  /** The slim strip of a laptop and a tablet; else a tile like the others, as on a phone. */
  strip?: boolean
  className?: string
}) {
  const titleId = useId()
  if (!strip) {
    return (
      <Tile name="my-week" title={MY_WEEK} className={className}>
        <WeekList week={week} className="flex flex-col gap-3 px-4 pb-4 sm:px-6" />
      </Tile>
    )
  }
  return (
    // A tile of Today's, as the tests and the browser check find them (`data-slot`), solid.
    <section
      aria-labelledby={titleId}
      data-slot="today-tile"
      data-tile="my-week"
      className={cn('@container min-w-0 rounded-lg border bg-card', className)}
    >
      {/* Its title beside its numbers: on one line once there is room, else the numbers one
          under the other. */}
      <div className="flex items-start gap-4 px-4 py-2 sm:px-6 @3xl:items-center @3xl:gap-8 @3xl:py-3">
        <h2
          id={titleId}
          className="shrink-0 pt-0.5 text-ui font-semibold text-foreground @3xl:pt-0"
        >
          {MY_WEEK}
        </h2>
        <WeekList
          week={week}
          className="flex min-w-0 flex-col gap-0.5 @3xl:flex-row @3xl:flex-wrap @3xl:gap-x-8 @3xl:gap-y-1"
        />
      </div>
    </section>
  )
}
