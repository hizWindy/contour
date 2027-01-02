/**
 * Board's rules (PLAN-V41 T2-4, choices 14 and 15): which meeting is in which list, which list a
 * phone shows, and whose pre-read just got ready. Plain functions with no screen.
 *
 * The server says each meeting's step, and a list is a step. So a card is in another list because
 * its step changed: nobody drags it, and nothing is worked out here.
 */
import type { MeetingRange, MeetingRangeItem, MeetingStep } from '@/api/hooks/meetings'
import { itemsOn } from './client-meetings'
import type { Period } from './view'

/** The three lists, in the order a meeting goes through them. */
export const BOARD_LISTS = ['to_prepare', 'ready', 'needs_follow_up'] as const
export type BoardList = (typeof BOARD_LISTS)[number]

/** How many cards a list shows before "Show all". */
export const CARDS_SHOWN = 8

export type BoardRows = Readonly<Record<BoardList, readonly MeetingRangeItem[]>>

/**
 * Each list's meetings, the soonest first. "To prepare" and "Ready" are of the days on the screen.
 * "Needs follow-up" is always the last 7 days, whatever days are shown, so Monday has Friday's.
 */
export function boardRows(
  { items, follow_ups: followUps }: Pick<MeetingRange, 'items' | 'follow_ups'>,
  { days }: Pick<Period, 'days'>,
  zone: string,
): BoardRows {
  const shown = itemsOn(items, days, zone)
  const on = (step: MeetingStep): MeetingRangeItem[] => shown.filter((item) => item.step === step)
  return { to_prepare: on('to_prepare'), ready: on('ready'), needs_follow_up: followUps }
}

/** The address's word for the one list a phone shows. */
const LIST_PARAM = 'list'

/** Which list a phone shows: "To prepare", unless the address says another. */
export function listFrom(params: URLSearchParams): BoardList {
  return BOARD_LISTS.find((value) => value === params.get(LIST_PARAM)) ?? 'to_prepare'
}

export function withList(params: URLSearchParams, list: BoardList): URLSearchParams {
  const next = new URLSearchParams(params)
  if (list === 'to_prepare') next.delete(LIST_PARAM)
  else next.set(LIST_PARAM, list)
  return next
}

/** Each meeting's step as an answer has it, to tell what the next one changed. */
export type Steps = ReadonlyMap<string, MeetingStep>

export function stepsOf(items: readonly MeetingRangeItem[]): Steps {
  return new Map(items.map(({ key, step }) => [key, step]))
}

/** My meetings that were "To prepare" in the last answer and are "Ready" in this one. */
export function gotReady(before: Steps, items: readonly MeetingRangeItem[]): MeetingRangeItem[] {
  return items.filter(
    (item) => item.mine && item.step === 'ready' && before.get(item.key) === 'to_prepare',
  )
}
