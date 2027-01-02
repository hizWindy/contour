/**
 * A client meeting's one step, as an icon and a word (PLAN-V41 choice 14), the same in Calendar,
 * Table and Board. The server decides the step (`meeting_step.py`); this only draws it. The icons
 * and inks are the ones the Meetings page has for the same things (`STATUS_LOOK`).
 */
import { Ban, CircleCheck, FileCheck, FilePlus, MessageSquareText, Notebook } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { MeetingStep } from '@/api/hooks/meetings'
import { STEP_NOTES, STEP_WORDS } from './view-words'

export interface StepLook {
  icon: LucideIcon
  /** The step in words, beside its icon: colour is never the only sign. */
  label: string
  /** What it means, in one sentence. */
  words: string
}

export const STEPS: Readonly<Record<MeetingStep, StepLook>> = {
  to_prepare: { icon: FilePlus, label: STEP_WORDS.to_prepare, words: STEP_NOTES.to_prepare },
  ready: { icon: FileCheck, label: STEP_WORDS.ready, words: STEP_NOTES.ready },
  needs_follow_up: {
    icon: MessageSquareText,
    label: STEP_WORDS.needs_follow_up,
    words: STEP_NOTES.needs_follow_up,
  },
  done: { icon: CircleCheck, label: STEP_WORDS.done, words: STEP_NOTES.done },
  no_notes: { icon: Notebook, label: STEP_WORDS.no_notes, words: STEP_NOTES.no_notes },
  cancelled: { icon: Ban, label: STEP_WORDS.cancelled, words: STEP_NOTES.cancelled },
}
