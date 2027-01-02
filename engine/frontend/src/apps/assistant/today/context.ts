/**
 * What Today's Next up says about its item (PLAN-V33 T4-3 and T4-4, choice 22), in plain code with
 * no screen, so each kind can be tested on its own. No AI: the words come from Today's answer.
 *
 * - **Over the big words:** what it is and when, like "Overdue, due Tue 17 Nov" (Ochre, with its
 *   clock) or "Meeting at 10:00 am".
 * - **The big words:** the task's subject, the meeting's company, the deal step's action, the calls
 *   to confirm, the pre-read's company, or the company worth a call.
 * - **Another project's item** (PLAN-V35 T1-4): when it is due over the big words (Ochre with
 *   its clock once late), its title (its number first when it stands for more than one), and its
 *   line under it. It has no context of its own.
 * - **Its context:** the last contact and what was said ("Last contact 3 weeks ago: 'Send the
 *   floor plan.'"), then the deal's value and stage ("A$250,000, Proposal"). When the last contact
 *   (an email, a meeting) is newer than the last call with a note, each has its own line, so the
 *   note is never dated by a contact it wasn't part of (TBC).
 *
 * And what Your day says with no meeting today (`noMeetingsLine`, PLAN-V41 choice 8).
 */
import type { TodayContext, TodayItem, TodayNextMeeting } from '@/api/types'
import { agoWords } from '@/apps/companies/dates'
import { dayText } from '@/apps/companies/meetings/words'
import { WORTH_A_CALL_THIS_MONTH } from '@/apps/research/account-words'
import { addDays } from '@/lib/due-date'
import { formatTime, melbourneDate } from '@/lib/format'
import { formatMoney, parseMoney } from '@/lib/money'
import { itemLate, meetingNow, type NextUpItem, type TodayRow } from './rows'
import {
  callsToConfirmWords,
  dealLine,
  dueWords,
  FIRST_CALLS,
  itemDueWords,
  itemTitleWords,
  KIND_WORDS,
  lastCallLine,
  lastContactLine,
  MEETING_NOW,
  meetingAtWords,
  NEXT_TOMORROW,
  nextMeetingWords,
  NO_MEETINGS_AHEAD,
  NO_MEETINGS_TODAY,
  PRE_READ_FOR_YOU,
  sentByWords,
} from './words'

/** A row's context, when Today's answer gave it one. */
export function contextOf(row: TodayRow): TodayContext | null {
  switch (row.kind) {
    case 'task':
      return row.task.context ?? null
    case 'meeting':
      return row.meeting.context ?? null
    case 'pre_read':
      return row.preRead.context ?? null
    case 'step':
      return row.step.context ?? null
    case 'deal':
      return row.deal.context ?? null
    case 'pick':
      return row.pick.context ?? null
    case 'move':
      return row.move.context ?? null
    case 'calls':
    case 'count':
    case 'item':
    case 'first_call':
      return null
  }
}

/** "A$250,000": a deal's amount, whole dollars, as the site writes money. */
export function dealAmount(amount: string | null | undefined): string | null {
  // An amount that can't be read shows as nothing, rather than as "unknown".
  if (parseMoney(amount) === null) return null
  return formatMoney(amount, { currency: 'AUD', decimals: 0 })
}

/** The deal's line: "A$250,000, Proposal". Null with no deal, or a deal with neither. */
export function dealLineOf(context: TodayContext | null | undefined): string | null {
  const deal = context?.deal
  if (!deal) return null
  return dealLine(dealAmount(deal.amount_aud), deal.stage)
}

/** The context's lines, in order: the last contact and what was said, then the deal. */
export function contextLines(
  context: TodayContext | null | undefined,
  today: string = melbourneDate(),
): string[] {
  if (!context) return []
  const lines: string[] = []
  const call = context.last_call
  const callDay = call ? melbourneDate(call.called_at) : ''
  const contact = context.last_contact
  if (call && callDay && (!contact || contact.slice(0, 10) <= callDay)) {
    // The newest contact was this call: its note says what was said.
    lines.push(lastContactLine(agoWords(callDay, today), call.note))
  } else if (contact) {
    lines.push(lastContactLine(agoWords(contact, today), null))
    if (call && callDay) lines.push(lastCallLine(agoWords(callDay, today), call.note))
  }
  const deal = dealLineOf(context)
  if (deal) lines.push(deal)
  return lines
}

/**
 * When another project's item is due, in Melbourne time: "Due today, 4:00 pm", "Due Thu 10 Dec",
 * or "Overdue, due today, 9:00 am" once its time has passed. Null with no due time.
 */
export function itemDue(
  item: Pick<TodayItem, 'due_at'>,
  day: string,
  now: Date = new Date(),
): string | null {
  if (!item.due_at) return null
  const dueDay = melbourneDate(item.due_at)
  if (!dueDay) return null
  return itemDueWords(
    dueDay === day ? null : dayText(dueDay, day),
    formatTime(item.due_at),
    itemLate(item, now),
  )
}

/**
 * Your day with no meeting today (PLAN-V41 choice 8): "No meetings today. Next: Tue 12 Jan,
 * 10:00 am, Northwind.", in Melbourne time, or that there is none in the next 2 weeks. Only "No
 * meetings today." while it isn't known which meetings are mine (my account isn't linked to
 * HubSpot yet), or from a server that doesn't say.
 */
export function noMeetingsLine(next: TodayNextMeeting | null | undefined, day: string): string {
  if (next?.state === 'none') return NO_MEETINGS_AHEAD
  const meeting = next?.state === 'found' ? next.meeting : null
  if (!meeting) return NO_MEETINGS_TODAY
  const on = melbourneDate(meeting.starts_at)
  return nextMeetingWords(
    // Two weeks away at most, so never with its year, over New Year too.
    on === addDays(day, 1) ? NEXT_TOMORROW : dayText(on, on),
    formatTime(meeting.starts_at),
    meeting.company.name,
  )
}

/** What Next up says about its item. */
export interface NextUpSays {
  /** Over the big words: what it is and when. Null: the big words say it. */
  eyebrow: string | null
  /** The eyebrow is an overdue task's: Ochre, with its clock and its words. */
  late: boolean
  /** An Off track deal step: its rating mark comes before the eyebrow. */
  offTrack: boolean
  /** For a screen reader, before the big words: "Call:". */
  heard: string | null
  title: string
  /** Under the big words: the company, or the meeting's title. */
  sub: string | null
  context: TodayContext | null
}

export function nextUpSays(item: NextUpItem, day: string, now: Date): NextUpSays {
  const { row } = item
  const context = contextOf(row)
  const base = { eyebrow: null, late: false, offTrack: false, heard: null, sub: null, context }
  switch (row.kind) {
    case 'task': {
      const { task } = row
      return {
        ...base,
        eyebrow: dueWords(task, dayText(task.due, day)),
        late: task.overdue,
        heard: `${KIND_WORDS[task.kind]}:`,
        title: task.subject,
        sub: task.company?.name ?? null,
      }
    }
    case 'meeting': {
      const { meeting } = row
      return {
        ...base,
        eyebrow: meetingNow(meeting, now)
          ? MEETING_NOW
          : meetingAtWords(formatTime(meeting.starts_at)),
        title: meeting.company.name,
        sub: meeting.title.trim() || null,
      }
    }
    case 'step': {
      const { step } = row
      return {
        ...base,
        eyebrow: step.words,
        offTrack: step.rating === 'red',
        title: step.action,
        sub: `${step.company.name} · ${step.name}`,
      }
    }
    case 'calls':
      return { ...base, title: callsToConfirmWords(row.count) }
    case 'pre_read': {
      const { preRead } = row
      return {
        ...base,
        eyebrow: preRead.sent_by
          ? `${PRE_READ_FOR_YOU} · ${sentByWords(preRead.sent_by)}`
          : PRE_READ_FOR_YOU,
        title: preRead.company.name,
        sub: preRead.title.trim() || null,
      }
    }
    case 'pick':
      return {
        ...base,
        eyebrow: WORTH_A_CALL_THIS_MONTH,
        title: row.pick.company,
        sub: row.pick.reasons[0]?.text.trim() || null,
      }
    case 'move':
      return { ...base, eyebrow: WORTH_A_CALL_THIS_MONTH, title: row.move.name }
    case 'deal':
      return { ...base, eyebrow: row.deal.why, title: row.deal.company.name, sub: row.deal.name }
    case 'count':
      return { ...base, title: String(row.count) }
    case 'first_call':
      // A first call lives in its own tile (PLAN-V35 T5-3), never in Next up: said in full anyway.
      return {
        ...base,
        eyebrow: FIRST_CALLS,
        title: row.call.company.name,
        sub: row.call.why_now.trim() || null,
      }
    case 'item': {
      // Another project's item (PLAN-V35 T1-4): its own words, and when it is due.
      const { item } = row
      return {
        ...base,
        eyebrow: itemDue(item, day, now),
        late: itemLate(item, now),
        title: itemTitleWords(item.title, item.count),
        sub: item.line?.trim() || null,
      }
    }
  }
}
