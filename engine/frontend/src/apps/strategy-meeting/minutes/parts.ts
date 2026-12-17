/**
 * What goes out, as parts the page ticks and sends (PLAN-V38 choice 27): one list of every task,
 * change, deal note and email, each with its key, its group, where it stands and why it can't go.
 * Pure, so the rules are tested alone.
 *
 * - **A part starts ticked** when it can go: not sent, with no problem (no HubSpot user, not a
 *   Contour address), and HubSpot is there for a part that goes to HubSpot. The page keeps the
 *   parts a person unticked, so a part added later (from the transcript) starts ticked too.
 * - **A failed part stays ticked:** it still has to go. Its own Try again sends it alone.
 * - **The main button's words follow the ticks** (choice 27): HubSpot's side is the tasks, the
 *   changes and the notes, as the server's "Sent: ..." counts them; the team's is the emails.
 */
import { formatTime } from '@/lib/format'
import type { Minutes, Outgoing } from './queries'
import {
  ALL_SENT,
  failedLine,
  HUBSPOT_UPDATED,
  leftFigure,
  NOTHING_TO_SEND,
  NOTHING_TO_SEND_YET,
  readyFigure,
  readyLine,
  SEND_ALL,
  SEND_HUBSPOT,
  SEND_TEAM,
  stillToHubSpot,
  SUMMARY_NOT_SENT,
  SUMMARY_SENT,
} from './words'

export type GroupKey = 'tasks' | 'changes' | 'notes' | 'emails'
export const GROUPS: readonly GroupKey[] = ['tasks', 'changes', 'notes', 'emails']

export type PartState = 'waiting' | 'sending' | 'sent' | 'failed'

export interface Part {
  key: string
  group: GroupKey
  state: PartState
  /** Why it can't go at all, in the server's words. It starts unticked and can't be ticked. */
  problem: string | null
  /** Why it didn't go, after a send. */
  error: string | null
  /** It needs HubSpot: a task, a note, or a change kept in HubSpot. */
  needsHubSpot: boolean
  /** Its deal, for the changes' line. */
  deal: string | null
}

/** Every part, in the groups' order. */
export function partsOf(outgoing: Outgoing): Part[] {
  return [
    ...outgoing.tasks.map((task) => ({
      key: task.key,
      group: 'tasks' as const,
      state: task.state,
      problem: task.problem,
      error: task.error,
      needsHubSpot: true,
      deal: task.deal_name,
    })),
    ...outgoing.changes.map((change) => ({
      key: change.key,
      group: 'changes' as const,
      state: change.state,
      problem: change.problem,
      error: change.error,
      needsHubSpot: change.where === 'hubspot',
      deal: change.deal_name,
    })),
    ...outgoing.notes.map((note) => ({
      key: note.key,
      group: 'notes' as const,
      state: note.state,
      problem: note.problem,
      error: note.error,
      needsHubSpot: true,
      deal: note.deal_name,
    })),
    ...outgoing.emails.map((email) => ({
      key: email.key,
      group: 'emails' as const,
      state: email.state,
      problem: email.problem,
      error: email.error,
      needsHubSpot: false,
      deal: null,
    })),
  ]
}

/** It can be ticked: not gone or going, no problem, and HubSpot is there if it needs it. */
export function canTick(part: Part, hubspotDown: boolean): boolean {
  if (part.state === 'sent' || part.state === 'sending') return false
  if (part.problem !== null) return false
  return !(hubspotDown && part.needsHubSpot)
}

/** The parts ticked now: every part that can go, but those the person unticked. */
export function tickedParts(
  parts: readonly Part[],
  unticked: ReadonlySet<string>,
  hubspotDown: boolean,
): Part[] {
  return parts.filter((part) => canTick(part, hubspotDown) && !unticked.has(part.key))
}

/** The main button's words, from what is ticked (choice 27). */
export function sendWords(ticked: readonly Part[]): string {
  const hubspot = ticked.some((part) => part.group !== 'emails')
  const team = ticked.some((part) => part.group === 'emails')
  if (hubspot && team) return SEND_ALL
  if (hubspot) return SEND_HUBSPOT
  if (team) return SEND_TEAM
  return NOTHING_TO_SEND
}

export interface Tally {
  tasks: number
  changes: number
  notes: number
  emails: number
}

/** How many of each group. */
export function tally(parts: readonly Part[]): Tally {
  const count = (group: GroupKey) => parts.filter((part) => part.group === group).length
  return {
    tasks: count('tasks'),
    changes: count('changes'),
    notes: count('notes'),
    emails: count('emails'),
  }
}

/** True once nothing that can ever go is left: every part without a problem went. */
export function allSent(parts: readonly Part[]): boolean {
  const live = parts.filter((part) => part.problem === null)
  return live.length > 0 && live.every((part) => part.state === 'sent')
}

/** "Sent to 7 people at 10:02 am.", or when the minutes went. */
export function sentLine(minutes: Minutes): string {
  if (minutes.sent_words) return `${minutes.sent_words}.`
  if (minutes.minutes_sent_at) return `Sent at ${formatTime(minutes.minutes_sent_at)}.`
  return ''
}

/**
 * The "Ready to send" tile: what is still to go, as the prototype words it. Before anything went,
 * "6 tasks · 3 changes" over "14 deal notes and 7 emails. Not sent yet."; then "HubSpot updated",
 * "Summary sent" or "All sent"; and with a failed part, how many are left and Try again.
 */
export function readyTile(
  minutes: Minutes,
  parts: readonly Part[],
): { figure: string; line: string } {
  const live = parts.filter((part) => part.problem === null)
  const left = live.filter((part) => part.state !== 'sent')
  const sent = live.filter((part) => part.state === 'sent')
  const failed = live.filter((part) => part.state === 'failed')
  if (live.length === 0) return { figure: NOTHING_TO_SEND, line: NOTHING_TO_SEND_YET }
  if (left.length === 0) return { figure: ALL_SENT, line: sentLine(minutes) }
  if (failed.length > 0) return { figure: leftFigure(left.length), line: failedLine(failed.length) }
  const still = tally(left)
  const hubspotLeft = still.tasks + still.changes + still.notes
  if (sent.length > 0 && hubspotLeft === 0) {
    return { figure: HUBSPOT_UPDATED, line: SUMMARY_NOT_SENT }
  }
  if (sent.length > 0 && still.emails === 0) {
    return { figure: SUMMARY_SENT, line: stillToHubSpot(still.tasks, still.changes, still.notes) }
  }
  return {
    figure: readyFigure(still.tasks, still.changes),
    line: readyLine(still.notes, still.emails),
  }
}
