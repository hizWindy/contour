/**
 * How the meeting's lines read, for the agenda, the project and "So far": a section's colour mark,
 * and the name a project goes by on screen.
 */
import type { SectionTone } from '../kit'
import type { MeetingGroup, MeetingItem, MeetingNote } from './api'
import { LAST_ACTIONS } from './words'

/** A section's colour mark; the two groups of their own have an icon instead. */
export const GROUP_TONES: Partial<Record<MeetingGroup['key'], SectionTone>> = {
  bd_now: 'now',
  cr_now: 'now',
  bd_next: 'next',
  cr_next: 'next',
  bd_focus: 'focus',
}

/** The project's name on screen: its company, or the deal's name when it has none. */
export function nameOf(item: MeetingItem | null | undefined): string {
  if (!item) return LAST_ACTIONS
  return item.company_name?.trim() || item.deal_name
}

/** A note still to show: AI reads it, or something in it waits for the chair. */
export function isOpenNote(note: MeetingNote): boolean {
  if (note.ai_state !== 'done') return true
  const proposals = [...note.actions, ...note.changes, ...note.already_open]
  // AI found nothing: the card says so until the chair closes it.
  return proposals.length === 0 || proposals.some((proposal) => proposal.state === 'new')
}
