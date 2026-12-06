/**
 * My week (PLAN-V33 T4-3, choice 24): my calls this week and my first meetings this month, against
 * the targets for the BD team, and the tasks I ticked done today. My own numbers only: the server
 * sends no one else's, and there is never a ranking.
 *
 * - **The number is big,** its words after it: "12 of 14 calls this week". With no target (not in
 *   the BD team), "12 calls this week".
 * - **Tasks done today** shows only when HubSpot counted them.
 * - **No numbers** (sign-in off, no HubSpot user, or they couldn't be read): the tile goes (TBC).
 */
import { CalendarCheck, CircleCheck, Phone, type LucideIcon } from 'lucide-react'
import type { TodayWeek } from '@/api/types'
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

export function MyWeekTile({ week, className }: { week: TodayWeek; className?: string }) {
  return (
    <Tile name="my-week" title={MY_WEEK} className={className}>
      <ul className="flex flex-col gap-3 px-4 pb-4 sm:px-6">
        {weekLines(week).map((line) => {
          const Icon = line.icon
          const number = String(line.count)
          // The words start with the number: it shows big, the rest after it.
          const rest = line.words.slice(number.length)
          return (
            <li key={line.id} className="flex items-start gap-3 text-ui text-muted-foreground">
              <Icon aria-hidden="true" className="mt-1.5 size-4 shrink-0" />
              <span className="min-w-0 break-words">
                <span className="text-section font-semibold text-foreground tabular-nums">
                  {number}
                </span>
                {rest}
              </span>
            </li>
          )
        })}
      </ul>
    </Tile>
  )
}
