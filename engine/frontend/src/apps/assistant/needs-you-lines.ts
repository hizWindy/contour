/**
 * The rows of Home's "Needs you today" in plain data (PLAN-V31 T3-2, choice 25), with no screen,
 * so each can be tested on its own: which rows (`topOfToday`: the top of Next up's list since
 * PLAN-V33 T4-2), where each goes, and what it says.
 *
 * - **Where a row goes** is where Today's own button goes: a task or a deal to its company (Today,
 *   for someone without Companies), a meeting to its pre-read (Today, where the pre-read is
 *   drafted, when it has none), a pre-read sent to me to its page, calls to their tab of Call
 *   logs, a deal's next step to the deal, a big move to its company or the lead's card, and a
 *   company worth a call to its page.
 * - **What it says:** a title and a line under it, in Today's words. A big move says the server's
 *   words ("Jump on this now: a new COO"), then Core Signal and its day. A company worth a call
 *   says so, then its strongest reason.
 * - **Another project's item** (PLAN-V35 T1-4) says its own words: its title (its number first
 *   when it stands for more than one, "4 Claims to approve"), then its line and when it is due. It
 *   goes to its own page, only a page of this app. Every kind has the same plain icon until it
 *   is given one of its own (`ITEM_ICONS`).
 * - **The phone Home's big number** (PLAN-V33 T5-2, choice 31): how many things ("4 things"), what
 *   a screen reader hears ("4 things need you today"), and the line that names them ("2 calls to
 *   confirm, 1 meeting at 2:00 pm, 1 deal step").
 */
import {
  Bell,
  Briefcase,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  CreditCard,
  FilePenLine,
  FileText,
  ListTodo,
  Mail,
  Phone,
  TriangleAlert,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { Today, TodayItem, TodayTask } from '@/api/types'
import { callLogsHref } from '@/apps/companies/call-logs/params'
import { preReadHref } from '@/apps/companies/meetings/params'
import { dayText } from '@/apps/companies/meetings/words'
import { needsLookTail, toConfirmTail, toConfirmWords } from '@/apps/companies/words'
import { WORTH_A_CALL_THIS_MONTH } from '@/apps/research/account-words'
import { TAB_ICONS } from '@/apps/strategy-meeting/names'
import { formatDate, formatNumber, formatTime, pluralise } from '@/lib/format'
import { NEEDS_YOU_COUNT } from './needs-you-shape'
import { TODAY_PATH } from './paths'
import { itemDue } from './today/context'
import {
  companyHref,
  dealHref,
  itemHref,
  itemLate,
  moveHref,
  moveReason,
  topOfToday,
  type NextUpItem,
  type NextUpKind,
  type NextUpOptions,
  type TodayRow,
} from './today/rows'
import {
  dueWords,
  itemTitleWords,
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

/**
 * An item's icon by its kind (PLAN-V35 T1-4), like `claims_to_approve`. A project that wants one
 * adds a line here. Every other kind gets the plain one.
 */
export const ITEM_ICONS: Readonly<Record<string, LucideIcon | undefined>> = {
  // The weekly report to check and send (PLAN-V35 T5-2): its page's own icon.
  weekly_report: FilePenLine,
  // Calendar's two (PLAN-V35 T6-7 and T6-8): the brief before a meeting booked here, with the
  // week view's own mark, and "How did it go?" after it.
  meeting_brief: CalendarCheck,
  meeting_follow_up: ClipboardCheck,
  // The card statement to code or export (PLAN-V35 T3-5): Card coding's own icon.
  card_statement: CreditCard,
  // The Strategy meeting's four (PLAN-V38 T1-5, choice 21), with choice 35's icons: the reminder
  // the day before and my late actions take their page's, the minutes to send Minutes', and the
  // meeting on the day the tab's own, as its title names the tab.
  strategy_updates: TAB_ICONS.statusUpdates,
  strategy_meeting: TAB_ICONS.tab,
  strategy_minutes: TAB_ICONS.minutes,
  strategy_late_actions: TAB_ICONS.actions,
}

/**
 * The plain icon, for a kind with none of its own: a bell (TBC at the look). Not the in-tray: that
 * is a new lead's mark, and it is in the first visit, which a second use from here would split.
 */
export const ITEM_ICON: LucideIcon = Bell

/** The icon of another project's item: its kind's own, else the plain one. */
export function itemIcon(item: Pick<TodayItem, 'kind'>): LucideIcon {
  return ITEM_ICONS[item.kind] ?? ITEM_ICON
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
 * A row of the top of Today as Home shows it. `day` is today in Melbourne (YYYY-MM-DD),
 * `canCompanies` whether this person may open a company's page, and `now` the moment it is (an
 * item's due time is late once it has passed).
 */
export function lineOf(
  row: TodayRow,
  day: string,
  canCompanies: boolean,
  now: Date = new Date(),
): NeedsYouLine | null {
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
    case 'count':
      // Waiting on you's numbers (PLAN-V33 T4-3): never in Next up's list.
      return null
    case 'first_call':
      // Today's first calls have their own tile (PLAN-V35 T5-3): never in Next up's list.
      return null
    case 'item': {
      // Another project's item (PLAN-V35 T1-4). A link that isn't a page of this app goes
      // nowhere else: the row stays on Today, where the item shows with no button.
      const { item } = row
      const said = item.line?.trim()
      const due = itemDue(item, day, now)
      return {
        id: row.id,
        to: itemHref(item) ?? TODAY_PATH,
        icon: itemIcon(item),
        title: itemTitleWords(item.title, item.count),
        detail: [
          ...(said ? [{ text: said }] : []),
          ...(due ? [{ text: due, late: itemLate(item, now) }] : []),
        ],
      }
    }
    case 'pick': {
      // The first company worth a call: last in Next up's list (PLAN-V33 choice 22).
      const { pick } = row
      const top = pick.reasons[0]?.text.trim()
      return {
        id: row.id,
        to: company(pick.hubspot_id),
        icon: Building2,
        title: pick.company,
        detail: [{ text: WORTH_A_CALL_THIS_MONTH }, ...(top ? [{ text: top }] : [])],
      }
    }
  }
}

/**
 * The lines Home shows for this day, at most 3: the top of Next up's list (PLAN-V33 T4-2), with
 * the companies worth a call (`picks`) and what was put off with Not now today (`notNow`).
 */
export function needsYouLines(
  today: Today,
  day: string,
  canCompanies: boolean,
  options: NextUpOptions = {},
): NeedsYouLine[] {
  return topOfToday(today, { ...options, count: NEEDS_YOU_COUNT }).flatMap(({ row }) => {
    const line = lineOf(row, day, canCompanies, options.now)
    return line ? [line] : []
  })
}

// --- The phone Home's big number (PLAN-V33 T5-2, choice 31) ---------------------------------------

/** The word after the big number: "4 things", "1 thing". */
export function thingsNoun(count: number): string {
  return count === 1 ? 'thing' : 'things'
}

/** The big number as a screen reader hears it: "4 things need you today". */
export function thingsNeedYou(count: number): string {
  return `${formatNumber(count)} ${count === 1 ? 'thing needs' : 'things need'} you today`
}

/** How many kinds of thing the line names before "and 3 more". */
export const LINE_KINDS = 3

/** One kind's words in the line: "2 calls to confirm", "1 meeting at 2:00 pm", "1 deal step". */
function kindWords(kind: NextUpKind, items: readonly NextUpItem[]): string {
  const count = items.reduce((sum, item) => sum + item.count, 0)
  switch (kind) {
    case 'overdue_task':
      return pluralise(count, 'overdue task')
    case 'today_task':
      return `${pluralise(count, 'task')} due today`
    case 'meeting': {
      const [only] = items
      return count === 1 && only?.row.kind === 'meeting'
        ? `1 meeting at ${formatTime(only.row.meeting.starts_at)}`
        : pluralise(count, 'meeting')
    }
    case 'off_track_step':
      return pluralise(count, 'deal step')
    case 'calls':
      return toConfirmWords(count)
    case 'pre_read':
      return `${pluralise(count, 'pre-read')} for you`
    case 'company':
      return pluralise(count, 'company', 'companies')
    case 'item': {
      // Another project's item names itself: "4 Claims to approve" (PLAN-V35 T1-4).
      const [only] = items
      return only?.row.kind === 'item'
        ? itemTitleWords(only.row.item.title, only.row.item.count)
        : pluralise(count, 'thing')
    }
  }
}

/**
 * The line under the big number that names the things, in Next up's order (choice 22): each kind
 * once, with its count, like "2 calls to confirm, 1 meeting at 2:00 pm, 1 deal step". After 3
 * kinds, the rest are counted: "and 3 more". The company worth a call isn't one of the things.
 * Another project's item is a kind of its own, named by its title (PLAN-V35 T1-4).
 */
export function thingsLine(items: readonly NextUpItem[]): string {
  const kinds = new Map<string, { kind: NextUpKind; group: NextUpItem[] }>()
  for (const item of items) {
    if (item.kind === 'company') continue
    const key = item.kind === 'item' ? item.id : item.kind
    const seen = kinds.get(key)
    if (seen) seen.group.push(item)
    else kinds.set(key, { kind: item.kind, group: [item] })
  }
  const groups = [...kinds.values()]
  const named = groups.slice(0, LINE_KINDS).map(({ kind, group }) => kindWords(kind, group))
  const more = groups
    .slice(LINE_KINDS)
    .reduce((sum, { group }) => sum + group.reduce((total, item) => total + item.count, 0), 0)
  const line = named.join(', ')
  return more > 0 ? `${line} and ${formatNumber(more)} more` : line
}
