/**
 * Which colour mark each section of the list has (PLAN-V38 choice 33), in one place for the tab:
 * Key projects, Status updates and the meeting screen draw `SectionMark` with it.
 */
import type { SectionTone } from './section-mark'

/** The list's five sections, as the API names them. */
export type SectionKey = 'bd_now' | 'bd_next' | 'bd_focus' | 'cr_now' | 'cr_next'

/**
 * Each section's colour mark: the one map Key projects, Status updates and the meeting screen
 * share. BD and CR alike: this quarter, next quarter, and Focus follow-up.
 */
export const SECTION_TONES: Readonly<Record<SectionKey, SectionTone>> = {
  bd_now: 'now',
  bd_next: 'next',
  bd_focus: 'focus',
  cr_now: 'now',
  cr_next: 'next',
}
