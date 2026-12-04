/**
 * The rows of Home's "Needs you today" in plain data (PLAN-V31 T3-2, choice 25), with no screen,
 * so each can be tested on its own: which rows (`topOfToday`), where each goes, and what it says.
 *
 * - **Where a row goes** is where Today's own button goes: a task or a deal to its company (Today,
 *   for someone without Companies), a meeting to its pre-read (Today, where the pre-read is
 *   drafted, when it has none), a pre-read sent to me to its page, calls to their tab of Call
 *   logs, a deal's next step to the deal, and a big move to its company or the lead's card.
 * - **What it says:** a title and a line under it, in Today's words. A big move says the server's
 *   words ("Jump on this now: a new COO"), then Core Signal and its day.
 */
import {
  Briefcase,
  CalendarCheck,
  ClipboardCheck,
  FileText,
  ListTodo,
  Mail,
  Phone,
  TriangleAlert,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { Today, TodayTask } from '@/api/types'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { preReadHref } from '@/apps/companies/meetings/params'
import { dayText } from '@/apps/companies/meetings/words'
import { needsLookTail, toConfirmTail } from '@/apps/companies/words'
import { formatDate, formatTime } from '@/lib/format'
import { NEEDS_YOU_COUNT } from './needs-you-shape'
import { TODAY_PATH } from './paths'
import {
  companyHref,
  dealHref,
  moveHref,
  moveReason,
  topOfToday,
  type TodayRow,
} from './today/rows'
import {
  dueWords,
  KIND_WORDS,
  PRE_READ_FOR_YOU,
  sentByWords,
  TODAY_LABEL,
  TOMORROW_LABEL,
} from './today/words'

const KIND_ICONS: Readonly<Record<TodayTask['kind'], LucideIcon>> = {
  call: Phone,
  email: Mail,
  todo: ListTodo,
}

/** A part of the line under a row's title. `late`: an overdue task's due words. */
interface Part {
  text: string
  late?: boolean
}

/** One row of the list, in plain data: where it goes and what it says. */
export interface NeedsYouLine {
  id: string
  to: string
  icon: LucideIcon
  /** The icon's colour, when the icon is a status (a call that needs a look). */
  ink?: string
  /** What the icon says, for a screen reader, before the title: "Call:". */
  heard?: string
  title: string
  detail: readonly Part[]
}

/**
 * A row of the top of Today as Home shows it. `day` is today in Melbourne (YYYY-MM-DD), and
 * `canCompanies` whether this person may open a company's page.
 */
export function lineOf(row: TodayRow, day: string, canCompanies: boolean): NeedsYouLine | null {
  const company = (key: string): string => (canCompanies ? companyHref(key) : TODAY_PATH)
  switch (row.kind) {
    case 'task': {
      const { task } = row
      return {
        id: row.id,
        to: task.company ? company(task.company.key) : TODAY_PATH,
        icon: KIND_ICONS[task.kind],
        heard: `${KIND_WORDS[task.kind]}:`,
        title: task.subject,
        detail: [
          ...(task.company ? [{ text: task.company.name }] : []),
          { text: dueWords(task, dayText(task.due, day)), late: task.overdue },
        ],
      }
    }
    case 'move': {
      const { move } = row
      const reason = moveReason(move)
      const href = moveHref(move)
      return {
        id: row.id,
        to: href && (!move.hubspot_id || canCompanies) ? href : TODAY_PATH,
        icon: Zap,
        title: move.name,
        detail: [
          { text: move.words },
          { text: reason.source },
          ...(reason.day ? [{ text: formatDate(reason.day) }] : []),
        ],
      }
    }
    case 'meeting': {
      const { meeting } = row
      const when = `${meeting.day === 'today' ? TODAY_LABEL : TOMORROW_LABEL}, ${formatTime(meeting.starts_at)}`
      return {
        id: row.id,
        to: meeting.form ? preReadHref(meeting.form.id) : TODAY_PATH,
        icon: CalendarCheck,
        title: meeting.company.name,
        detail: [{ text: when }, ...(meeting.title.trim() ? [{ text: meeting.title }] : [])],
      }
    }
    case 'pre_read': {
      const { preRead } = row
      return {
        id: row.id,
        to: preReadHref(preRead.form_id),
        icon: FileText,
        title: preRead.company.name,
        detail: [
          { text: PRE_READ_FOR_YOU },
          ...(preRead.sent_by ? [{ text: sentByWords(preRead.sent_by) }] : []),
        ],
      }
    }
    case 'calls': {
      const tail = row.tab === 'to_confirm' ? toConfirmTail(row.count) : needsLookTail(row.count)
      return {
        id: row.id,
        to: callLogsHref(row.tab),
        icon: row.tab === 'to_confirm' ? ClipboardCheck : TriangleAlert,
        ink: row.tab === 'needs_look' ? 'text-review-ink' : undefined,
        title: `${String(row.count)} ${tail}`,
        detail: [],
      }
    }
    case 'step': {
      const { step } = row
      return {
        id: row.id,
        to: dealHref(step.id),
        icon: Briefcase,
        title: step.action,
        detail: [{ text: step.company.name }, { text: step.name }],
      }
    }
    case 'deal': {
      const { deal } = row
      return {
        id: row.id,
        to: company(deal.company.key),
        icon: Briefcase,
        title: deal.company.name,
        detail: [{ text: deal.name }, { text: deal.why }],
      }
    }
    case 'pick':
      // Today's own part, never in its top 3 (`topOfToday`).
      return null
  }
}

/** The lines Home shows for this day, at most 3. */
export function needsYouLines(today: Today, day: string, canCompanies: boolean): NeedsYouLine[] {
  return topOfToday(today, NEEDS_YOU_COUNT).flatMap((row) => {
    const line = lineOf(row, day, canCompanies)
    return line ? [line] : []
  })
}
