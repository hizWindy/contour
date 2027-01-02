/**
 * The rules of a client meeting's one next step (PLAN-V41 choice 15), for its button
 * (`next-step.tsx`) and for what is around it: what starts its pre-read, whether it is being
 * written, and whether this person has a button for it at all.
 */
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import type { MeetingFormStart } from '@/api/types'
import type { CallLogsTab } from '@/apps/companies/call-logs/params'
import { useDraftFor, type DraftIt } from '@/apps/companies/meetings/use-draft-it'
import type { MeetingActions } from './meeting-actions'

/** What starts its pre-read: HubSpot's meeting, or what it is when HubSpot doesn't have it. */
export function draftBody(item: MeetingRangeItem): MeetingFormStart | null {
  if (item.button !== 'draft_it') return null
  if (item.meeting_id !== null) return { meeting_id: item.meeting_id, where: item.where }
  if (item.company_key === null) return null
  return {
    company_key: item.company_key,
    title: item.title,
    starts_at: item.starts_at,
    ends_at: item.ends_at,
    where: item.where,
  }
}

/** "Draft it" for this meeting, on this page. */
export function useDraftHere(item: MeetingRangeItem): DraftIt {
  return useDraftFor(draftBody(item), { stay: true })
}

/** Its pre-read is being written, or is just about to be. */
export function isDrafting(item: MeetingRangeItem, draftIt: DraftIt): boolean {
  return item.pre_read === null ? draftIt.pending : item.pre_read.status === 'drafting'
}

/** True when this person has a button for it: what a card leaves room for. */
export function hasNextStep(item: MeetingRangeItem, actions: MeetingActions | null): boolean {
  if (actions === null) return false
  if (item.button === 'draft_it') return actions.mayDraft && draftBody(item) !== null
  if (item.button === 'open_pre_read') return item.pre_read !== null
  if (item.button === 'how_did_it_go') return actions.mayFollowUp && item.booking_id !== null
  if (actions.logMeeting === null) return false
  if (item.button === 'send_notes') return waitsIn(item) !== null
  return item.button === 'log_meeting' && item.meeting_id !== null
}

/** The tab of my Call logs where its notes wait to be sent. Null: none of mine do. */
export function waitsIn({ notes_wait: where }: MeetingRangeItem): CallLogsTab | null {
  return where && where !== 'teammate' ? where : null
}
